import ts from 'typescript';

// Vinext includes route IDs and patterns for the authenticated 410 handlers
// in its browser manifest. Only those metadata values are exempt: a request
// to a retired endpoint, even in that same bundle, must still fail verification.
export function hasRetiredGenerationReference(code) {
  const source = ts.createSourceFile(
    'bundle.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS,
  );
  let found = false;
  function visit(node) {
    if (found) return;
    if (
      ts.isStringLiteralLike(node) || ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
    ) {
      const value = node.text;
      if (/\/api\/generate\/(?:select|review|formats)(?:$|[/?#])/.test(value)) {
        if (/^route(?:-handler)?:/.test(value)) return;
        const property = node.parent;
        if (
          ts.isPropertyAssignment(property) && property.name.text === 'pattern' &&
          ts.isObjectLiteralExpression(property.parent) &&
          property.parent.properties.some((entry) =>
            ts.isPropertyAssignment(entry) && entry.name.text === 'id' &&
            ts.isStringLiteralLike(entry.initializer) &&
            [`route:${value}`, `route-handler:${value}`].includes(entry.initializer.text),
          )
        ) return;
        found = true;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}
