// Mini-Testwebsite für lokale Crawler-Tests (nur Entwicklung)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/site');
http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/alt.html') { res.writeHead(301, { location: '/zwischen.html' }); return res.end(); }
  if (p === '/zwischen.html') { res.writeHead(302, { location: '/kontakt.html' }); return res.end(); }
  const f = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end('<h1>404</h1>'); }
  const type = f.endsWith('.xml') ? 'application/xml' : f.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(res);
}).listen(Number(process.env.FIXTURE_PORT || 8088));
