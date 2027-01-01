// Крошечный статический сервер без зависимостей: node tools/serve.mjs [порт]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const root = fileURLToPath(new URL('..', import.meta.url)), port = Number(process.argv[2] || process.env.PORT || 8080);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
http.createServer(async (req, res) => {
  try {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (p.split(sep).some((x) => x.startsWith('.'))) throw 0;
    if (p.endsWith(sep) || p === '/') p = join(p, 'index.html');
    const f = join(root, p);
    if (!(await stat(f)).isFile()) throw 0;
    res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(await readFile(f));
  } catch { res.writeHead(404); res.end('404'); }
}).listen(port, () => {
  console.log(`Порох и Соль: http://localhost:${port}`);
  for (const l of Object.values(networkInterfaces()).flat()) if (l.family === 'IPv4' && !l.internal) console.log(`  с телефона в той же сети: http://${l.address}:${port}`);
});
