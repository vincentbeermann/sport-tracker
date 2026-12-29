// Sport — local dev server (forked from 600, no dependencies).
//
// Serves Code/public AND proxies the Firebase Auth + Firestore emulators under
// the SAME origin. Embedded preview browsers block cross-origin GETs to other
// local ports, which breaks the Firestore SDK's channel; same-origin avoids it.
//
// Usage (from the repo root), emulators up + this server on :5058:
//   firebase emulators:exec --only auth,firestore --project demo-sport-tracker \
//     "node Code/dev-server.mjs"
// Then open http://localhost:5058 — firebase-init.js detects port 5058 and
// points the SDK at this origin. Nothing here is deployed (it lives outside
// Code/public).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 5058;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const FIRESTORE = { host: '127.0.0.1', port: 8282 };
const AUTH = { host: '127.0.0.1', port: 9299 };

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

function target(url) {
  if (url.startsWith('/google.firestore.v1.Firestore/') || url.startsWith('/v1/projects/')) return FIRESTORE;
  if (url.startsWith('/identitytoolkit.googleapis.com/') || url.startsWith('/securetoken.googleapis.com/') ||
      url.startsWith('/emulator/') || url.startsWith('/www.googleapis.com/')) return AUTH;
  return null;
}

function proxy(req, res, t) {
  const headers = { ...req.headers, host: `${t.host}:${t.port}` };
  const up = http.request({ host: t.host, port: t.port, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on('error', (e) => { res.writeHead(502); res.end('emulator not reachable: ' + e.message); });
  req.pipe(up);
}

function serveStatic(req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  });
}

http.createServer((req, res) => {
  const t = target(req.url);
  if (t) proxy(req, res, t); else serveStatic(req, res);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Sport dev server: http://localhost:${PORT}  (static + emulator proxy)`);
});
