import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Review pointers only: nesting does not prove that an algorithm is inefficient.
const root = fileURLToPath(new URL('..', import.meta.url));
const prefixes = process.argv.slice(2);
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root },
)
  .toString()
  .split('\0')
  .filter(
    (file) =>
      /\.(?:[cm]?js|[cm]?ts|tsx|jsx|html)$/.test(file) &&
      !file.startsWith('.agents/') &&
      (!prefixes.length || prefixes.some((prefix) => file.startsWith(prefix))),
  );
const iterations = new Set([
  'map',
  'flatMap',
  'filter',
  'reduce',
  'reduceRight',
  'forEach',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'sort',
  'toSorted',
]);
const scans = new Set([...iterations, 'includes', 'indexOf', 'lastIndexOf']);
const repeatedSites = [];
const parseErrors = [];
const groups = {};
let explicitLoops = 0;
let collectionCalls = 0;

function operation(node) {
  return ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression)
    ? node.expression.name.text
    : undefined;
}

function isLoop(node) {
  return (
    ts.isForStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node)
  );
}

for (const file of files) {
  const group = file.includes('/') ? file.split('/')[0] : 'root';
  groups[group] = (groups[group] ?? 0) + 1;
  let content = readFileSync(join(root, file), 'utf8');
  if (file.endsWith('.html')) {
    const parts = [];
    let end = 0;
    for (const match of content.matchAll(
      /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi,
    )) {
      const start = match.index + match[0].indexOf('>') + 1;
      parts.push(content.slice(end, start).replace(/[^\r\n]/g, ' '), match[1]);
      end = start + match[1].length;
    }
    parts.push(content.slice(end).replace(/[^\r\n]/g, ' '));
    content = parts.join('');
  }
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.html') ? ts.ScriptKind.JS : undefined,
  );
  for (const diagnostic of source.parseDiagnostics) {
    parseErrors.push({
      file,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
    });
  }
  function location(node) {
    return {
      line:
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    };
  }
  function visit(node, repeatedBy) {
    const name = operation(node);
    const loop = isLoop(node);
    if (loop) explicitLoops++;
    if (scans.has(name)) collectionCalls++;
    if ((loop || scans.has(name)) && repeatedBy.length) {
      const start = node.getStart(source);
      repeatedSites.push({
        file,
        ...location(node),
        operation: loop ? ts.SyntaxKind[node.kind] : name,
        repeatedBy,
        code: source.text
          .slice(start, Math.min(node.end, start + 800))
          .replace(/\s+/g, ' ')
          .slice(0, 200),
      });
    }
    if (ts.isFunctionLike(node)) {
      const parent = node.parent;
      repeatedBy =
        ts.isCallExpression(parent) &&
        parent.arguments.includes(node) &&
        iterations.has(operation(parent))
          ? [
              ...repeatedBy,
              { operation: operation(parent), ...location(parent) },
            ]
          : [];
    }
    if (loop) {
      const inside = [
        ...repeatedBy,
        { operation: ts.SyntaxKind[node.kind], ...location(node) },
      ];
      if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
        visit(node.initializer, repeatedBy);
        visit(node.expression, repeatedBy);
        visit(node.statement, inside);
      } else if (ts.isForStatement(node)) {
        if (node.initializer) visit(node.initializer, repeatedBy);
        if (node.condition) visit(node.condition, inside);
        if (node.incrementor) visit(node.incrementor, inside);
        visit(node.statement, inside);
      } else {
        visit(node.expression, inside);
        visit(node.statement, inside);
      }
      return;
    }
    ts.forEachChild(node, (child) => visit(child, repeatedBy));
  }
  visit(source, []);
}

process.stdout.write(
  `${JSON.stringify(
    {
      files: files.length,
      groups,
      explicitLoops,
      collectionCalls,
      parseErrors,
      repeatedSites,
    },
    null,
    2,
  )}\n`,
);
if (parseErrors.length) process.exitCode = 1;
