import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const lockPath = path.join(root, 'scripts/font-sources.lock.json');
const lock = await readFile(lockPath, 'utf8')
  .then(JSON.parse)
  .catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return {};
  });

export async function fontPackage(slug) {
  if (!/^[a-z0-9-]+$/.test(slug)) throw Error('Invalid font slug.');
  let entry = lock[slug];
  if (!entry) {
    for (const scope of ['@fontsource-variable', '@fontsource']) {
      const name = `${scope}/${slug}`;
      const response = await fetch(
        `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`,
      );
      if (response.status === 404) continue;
      if (!response.ok)
        throw Error(
          `Font metadata unavailable for ${slug}: ${response.status}`,
        );
      const pkg = await response.json();
      if (
        !pkg.dist?.integrity?.startsWith('sha512-') ||
        !pkg.dist?.tarball?.startsWith('https://registry.npmjs.org/')
      )
        throw Error('Unverified font package.');
      entry = {
        name,
        version: pkg.version,
        integrity: pkg.dist.integrity,
        tarball: pkg.dist.tarball,
        variable: scope === '@fontsource-variable',
      };
      lock[slug] = entry;
      // All additions are made to the shared object before awaiting this write.
      await writeFile(lockPath, JSON.stringify(lock, null, 2) + '\n');
      break;
    }
  }
  if (!entry) throw Error(`Fontsource does not provide ${slug}.`);
  const folder = path.join(
    root,
    'work/font-sources',
    `${slug}-${entry.version}${entry.variable ? '-variable' : ''}`,
  );
  const base = path.join(folder, 'package');
  if (
    !(await access(path.join(base, 'metadata.json')).then(
      () => true,
      () => false,
    ))
  ) {
    await mkdir(folder, { recursive: true });
    const response = await fetch(entry.tarball);
    if (!response.ok)
      throw Error(`Font package unavailable for ${slug}: ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (
      'sha512-' + createHash('sha512').update(data).digest('base64') !==
      entry.integrity
    )
      throw Error(`Font integrity mismatch: ${slug}`);
    const archive = path.join(folder, 'source.tgz');
    await writeFile(archive, data);
    const entries = execFileSync('tar', ['-tzf', archive], {
      encoding: 'utf8',
      windowsHide: true,
    })
      .trim()
      .split(/\r?\n/);
    if (
      entries.some(
        (file) =>
          !file.startsWith('package/') ||
          file.split(/[\\/]/).includes('..') ||
          file.includes(':'),
      )
    )
      throw Error('Unsafe font archive path.');
    execFileSync('tar', ['-xzf', archive, '-C', folder], { windowsHide: true });
  }
  return { base, variable: entry.variable };
}
