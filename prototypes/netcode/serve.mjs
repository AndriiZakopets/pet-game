// Minimal static file server for the browser demo: node serve.mjs [port]
// If the port is busy, the next free one is used.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.argv[2] ?? process.env.PORT ?? 5180);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/' || path === '/web') return res.writeHead(302, { location: '/web/' }).end();
  const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

let attempt = 0;
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE' || attempt >= 20) throw err;
  console.log(`Port ${port + attempt} is busy, trying ${port + attempt + 1}...`);
  attempt++;
  server.listen(port + attempt, '127.0.0.1');
});
server.on('listening', () => console.log(`Netcode prototype: http://localhost:${server.address().port}/web/`));
server.listen(port, '127.0.0.1');
