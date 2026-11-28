import { readdir, writeFile } from 'node:fs/promises';
const name = process.argv[2];
if (!name || !/^[a-z][a-z0-9_]{1,70}$/.test(name))
  throw new Error(
    'Provide a short migration name, for example: npm run db:new -- add_design_tags',
  );
const directory = new URL('../db/postgres/', import.meta.url);
const files = (await readdir(directory)).filter((file) =>
  /^\d{4}_.+\.sql$/.test(file),
);
const next = Math.max(-1, ...files.map((file) => Number(file.slice(0, 4)))) + 1;
const filename = `${String(next).padStart(4, '0')}_${name}.sql`;
await writeFile(
  new URL(filename, directory),
  '-- Applied atomically by npm run db:init. Never edit an applied migration.\n',
  { flag: 'wx' },
);
console.log(`Created db/postgres/${filename}`);
