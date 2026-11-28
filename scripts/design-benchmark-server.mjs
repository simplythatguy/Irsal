import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';

// Local-only evaluation artifacts. No credentials or production data are exposed.
const root = resolve('work/benchmark');
await mkdir(root, { recursive: true });
const origins = new Set(['http://localhost:3000', 'http://127.0.0.1:3000']);
createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !origins.has(origin)) { res.writeHead(403); res.end(); return; }
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const path = new URL(req.url, 'http://localhost:3001').pathname;
  try {
    if (req.method === 'GET' && path === '/cases') {
      res.setHeader('Content-Type', 'application/json');
      res.end(await readFile('docs/poster-benchmark-60.json')); return;
    }
    if (req.method === 'GET' && path === '/pilot') {
      res.setHeader('Content-Type', 'application/json');
      const source = JSON.parse(await readFile('work/buildfest-quality/baseline-design.json', 'utf8'));
      const result = JSON.parse(await readFile('work/buildfest-quality/new-generation.json', 'utf8'));
      res.end(JSON.stringify({brief: source.brief, result})); return;
    }
    if (req.method === 'GET' && path === '/state') {
      res.setHeader('Content-Type', 'application/json');
      res.end(await readFile(join(root, 'state.json')).catch(() => Buffer.from('{}'))); return;
    }
    if (req.method === 'GET' && path === '/files') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(await readdir(root, {recursive:true}))); return;
    }
    const artifact = /^\/artifacts\/(pilot|round-\d+)\/([a-z0-9-]+)\/([a-z0-9-]+\.(?:json|jpg|png|svg))$/.exec(path);
    const target = path === '/state' ? join(root, 'state.json') : artifact ? join(root, artifact[1], artifact[2], artifact[3]) : null;
    if (target && req.method === 'GET') {
      res.setHeader('Content-Type', target.endsWith('.json') ? 'application/json' : target.endsWith('.svg') ? 'image/svg+xml' : target.endsWith('.png') ? 'image/png' : 'image/jpeg');
      res.end(await readFile(target)); return;
    }
    if (target && req.method === 'POST') {
      let size = 0; const chunks = [];
      for await (const chunk of req) { size += chunk.length; if (size > 25000000) throw Error('Artifact too large'); chunks.push(chunk); }
      if (artifact) await mkdir(join(root, artifact[1], artifact[2]), {recursive:true});
      await writeFile(target, Buffer.concat(chunks));
      res.setHeader('Content-Type', 'application/json'); res.end('{"saved":true}'); return;
    }
    res.writeHead(404); res.end('Not found');
  } catch (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 500); res.end(String(error.message)); }
}).listen(3001, '127.0.0.1', () => process.stdout.write('Local design benchmark artifacts: http://127.0.0.1:3001\n'));
