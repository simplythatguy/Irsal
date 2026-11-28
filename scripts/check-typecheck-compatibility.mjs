import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const compilers = ['typescript', 'typescript-native'];
function check(compiler, cwd) {
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules', compiler, 'bin/tsc'),
      '--noEmit',
      '--incremental',
      'false',
      '--pretty',
      'false',
    ],
    { cwd, encoding: 'utf8', timeout: 120000 },
  );
  if (result.error) throw result.error;
  assert.equal(result.signal, null, `${compiler} was interrupted`);
  return { status: result.status, output: result.stdout + result.stderr };
}

for (const compiler of compilers) {
  const result = check(compiler, root);
  assert.equal(
    result.status,
    0,
    `${compiler} project check failed:\n${result.output}`,
  );
}
const fixture = await mkdtemp(join(tmpdir(), 'irsal-typecheck-'));
try {
  await writeFile(
    join(fixture, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: 'ES2022',
        types: [],
        skipLibCheck: true,
      },
      files: ['errors.ts'],
    }),
  );
  await writeFile(
    join(fixture, 'errors.ts'),
    `export {};
const numberValue: number = "wrong";
function acceptsNumber(value: number) { return value; }
acceptsNumber("wrong");
const object = { value: 1 };
object.missing;
function nullable(value: string | null) { return value.length; }
// @ts-expect-error Deliberately unused suppression
const fine = 1;
`,
  );
  for (const compiler of compilers) {
    const result = check(compiler, fixture);
    assert.ok(
      Number.isInteger(result.status) && result.status > 0,
      `${compiler} accepted known errors`,
    );
    const codes = [...result.output.matchAll(/TS(\d+)/g)]
      .map((match) => Number(match[1]))
      .sort((a, b) => a - b);
    assert.deepEqual(
      codes,
      [2322, 2339, 2345, 2578, 18047],
      `${compiler} diagnostic mismatch:\n${result.output}`,
    );
  }
} finally {
  await rm(fixture, { recursive: true, force: true });
}
console.log(
  'Native and legacy TypeScript pass the project and reject all five known errors.',
);
