/* ═══════════════════════════════════════════════════════
   GAME HUB — servidor (Railway)
   · Sirve los archivos estáticos (HTML/CSS/JS)
   · WebSocket: emparejamiento por código de sala + relay
     de los mensajes de juego entre los dos jugadores.

   El servidor NO conoce las reglas de los juegos: solo
   reenvía los mensajes tal cual (contrato move/wall/restart).
   ═══════════════════════════════════════════════════════ */

'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');   // solo se sirven los archivos del cliente

/* ─── Servidor de archivos estáticos ─────────────────── */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2':'font/woff2',
};

// Archivos que no deben servirse nunca
const BLOCKED = new Set(['server.js', 'package.json', 'package-lock.json']);

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); res.end('Method Not Allowed'); return;
  }

  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';

  const filePath = path.join(ROOT, path.normalize(urlPath));

  // Protección contra path traversal y archivos sensibles
  if (!filePath.startsWith(ROOT) ||
      filePath.includes('node_modules') ||
      BLOCKED.has(path.basename(filePath))) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

/* ─── WebSocket: salas + relay ───────────────────────── */
const wss   = new WebSocketServer({ server });
const rooms = new Map();   // code -> { host, guest, game }

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin O/0/I/1/L (ambiguos)

function makeCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
  } while (rooms.has(code));
  return code;
}

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function peerOf(ws) {
  const room = ws.room && rooms.get(ws.room);
  if (!room) return null;
  return ws.role === 'host' ? room.guest : room.host;
}

// Saca a `ws` de su sala; opcionalmente avisa al oponente. Elimina la sala.
function part(ws, notify) {
  const peer = peerOf(ws);
  if (notify) send(peer, { t: 'peer-left' });
  if (ws.room) rooms.delete(ws.room);
  if (peer) { peer.room = null; peer.role = null; }
  ws.room = null;
  ws.role = null;
}

wss.on('connection', ws => {
  ws.room = null;
  ws.role = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    switch (m.t) {
      case 'create': {
        part(ws, true);
        const code = makeCode();
        rooms.set(code, { host: ws, guest: null, game: m.game || 'connect' });
        ws.room = code;
        ws.role = 'host';
        send(ws, { t: 'created', code });
        break;
      }

      case 'setgame': {
        const room = ws.role === 'host' && rooms.get(ws.room);
        if (room) room.game = m.game || room.game;
        break;
      }

      case 'join': {
        const code = String(m.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room)             { send(ws, { t: 'error', reason: 'not-found' }); break; }
        if (room.host === ws)  { send(ws, { t: 'error', reason: 'self' });      break; }
        if (room.guest)        { send(ws, { t: 'error', reason: 'full' });      break; }

        part(ws, true);            // por si venía de otra sala
        // La sala pudo eliminarse arriba si ws era su host; revalidar.
        const target = rooms.get(code);
        if (!target || target.guest) { send(ws, { t: 'error', reason: 'not-found' }); break; }

        target.guest = ws;
        ws.room = code;
        ws.role = 'guest';
        send(target.host,  { t: 'start', game: target.game, role: 'host'  });
        send(target.guest, { t: 'start', game: target.game, role: 'guest' });
        break;
      }

      case 'msg': {
        send(peerOf(ws), { t: 'msg', data: m.data });
        break;
      }

      case 'leave': {
        part(ws, true);
        break;
      }
    }
  });

  ws.on('close', () => part(ws, true));
  ws.on('error', () => part(ws, true));
});

// Keep-alive: cierra conexiones muertas (evita salas fantasma)
const heartbeat = setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`Game Hub escuchando en el puerto ${PORT}`);
});
