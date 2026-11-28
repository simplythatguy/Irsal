import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function readCliTestTargets() {
  try {
    if (existsSync('/proc/self/cmdline')) {
      const parts = readFileSync('/proc/self/cmdline', 'utf8')
        .split('\0')
        .filter(Boolean);
      const testIdx = parts.indexOf('test');
      return testIdx >= 0
        ? parts.slice(testIdx + 1).filter((arg) => !arg.startsWith('-'))
        : [];
    }
    const ps = spawnSync('ps', ['-o', 'args=', '-p', String(process.pid)], {
      encoding: 'utf8',
    });
    if (ps.status === 0 && ps.stdout) {
      const tokens = ps.stdout.trim().split(/\s+/);
      const testIdx = tokens.indexOf('test');
      return testIdx >= 0
        ? tokens.slice(testIdx + 1).filter((arg) => !arg.startsWith('-'))
        : [];
    }
  } catch {
    // Fall back to full test suite.
  }
  return [];
}

const targets = readCliTestTargets();
const result =
  targets.length > 0
    ? spawnSync('node', ['--experimental-strip-types', '--test', ...targets], {
        cwd: root,
        stdio: 'inherit',
      })
    : spawnSync('bun', ['run', 'test'], {
        cwd: root,
        stdio: 'inherit',
      });

if (result.error) throw result.error;
process.exit(result.status ?? 1);
