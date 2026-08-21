/* ═══════════════════════════════════════════════════════
   GAME HUB — CAPA GENÉRICA (red por WebSocket + lobby + enrutado)
   Vanilla JS · WebSocket contra el servidor propio (Railway)
   ═══════════════════════════════════════════════════════

   Contrato de un juego (se registra con CX.registerGame):
     {
       id:       'connect' | 'quoridor',
       screenId: 'connect-screen',       // id del <div class="screen">
       start({ isHost, localPlayer }),   // inicia y renderiza el juego
       onData(msg),                      // mensaje remoto ya parseado
       stop()                            // limpieza al volver al lobby
     }

   El juego envía acciones con CX.net.send({...}); el servidor las
   reenvía al otro jugador de la sala, que las recibe en onData().

   Protocolo cliente ⇄ servidor (envoltura WebSocket):
     → { t:'create', game }      crea sala y pide un código
     → { t:'setgame', game }     el host cambia el juego elegido
     → { t:'join', code }        el invitado entra a una sala
     → { t:'msg', data }         reenvía una acción de juego al rival
     → { t:'leave' }             sale de la sala
     ← { t:'created', code }     código de la sala recién creada
     ← { t:'start', game, role } ambos jugadores; arranca la partida
     ← { t:'msg', data }         acción de juego del rival
     ← { t:'peer-left' }         el rival se fue / se cayó
     ← { t:'error', reason }     'not-found' | 'full' | 'self'
   ─────────────────────────────────────────────────────── */

'use strict';

const CX = (window.CX = {
  games: {},
  activeGame: null,
  registerGame(g) { this.games[g.id] = g; },
});

/* ─── DOM refs (lobby) ───────────────────────────────── */
const $ = id => document.getElementById(id);

const lobbyEl      = $('lobby');
const gameSelectEl = $('game-select');
const myPeerIdEl   = $('my-peer-id');
const copyBtn      = $('copy-btn');
const remoteInput  = $('remote-id-input');
const connectBtn   = $('connect-btn');
const hostStatusEl = $('host-status');
const joinStatusEl = $('join-status');

/* ─── Estado de red ──────────────────────────────────── */
let ws           = null;
let isHost       = false;
let selectedGame = 'connect';
let myCode       = '';
let reconnectTimer = null;

/* ══════════════════════════════════════════════════════
   PANTALLAS
   ══════════════════════════════════════════════════════ */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s =>
    s.classList.toggle('active', s.id === id)
  );
}

/* ══════════════════════════════════════════════════════
   ENVÍO / RECEPCIÓN
   ══════════════════════════════════════════════════════ */
CX.net = {
  get isHost() { return isHost; },
  send(obj) { sendCtrl({ t: 'msg', data: obj }); },
};

function sendCtrl(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function handleServerMsg(raw) {
  let m;
  try {
    m = JSON.parse(raw);
  } catch (e) {
    console.warn('Datos inválidos del servidor:', raw);
    return;
  }

  switch (m.t) {
    case 'created':   onRoomCreated(m.code);            break;
    case 'start':     onStart(m);                       break;
    case 'msg':       if (CX.activeGame) CX.activeGame.onData(m.data); break;
    case 'peer-left': onPeerLeft();                     break;
    case 'error':     onJoinError(m.reason);            break;
  }
}

/* ══════════════════════════════════════════════════════
   WEBSOCKET
   ══════════════════════════════════════════════════════ */
function initSocket() {
  clearTimeout(reconnectTimer);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.onopen    = () => { if (!CX.activeGame) createRoom(); };
  ws.onmessage = ev => handleServerMsg(ev.data);
  ws.onclose   = onSocketClosed;
  ws.onerror   = () => { /* onclose se encargará de reconectar */ };
}

function createRoom() {
  myCode = '';
  myPeerIdEl.textContent = 'Generando código…';
  copyBtn.disabled = true;
  sendCtrl({ t: 'create', game: selectedGame });
}

function onSocketClosed() {
  if (CX.activeGame) {
    alert('Se perdió la conexión con el servidor. Volviendo al lobby…');
    try { CX.activeGame.stop(); } catch (e) {}
    CX.activeGame = null;
    showScreen('lobby');
    resetLobbyUI();
  }
  myPeerIdEl.textContent = 'Reconectando…';
  copyBtn.disabled = true;
  reconnectTimer = setTimeout(initSocket, 1500);
}

/* ── Mensajes del servidor ──────────────────────────── */
function onRoomCreated(code) {
  myCode = code;
  myPeerIdEl.textContent = code;
  copyBtn.disabled = false;
}

function onStart(m) {
  isHost = (m.role === 'host');
  startGame(m.game);
}

function onPeerLeft() {
  if (CX.activeGame) {
    alert('Tu oponente se desconectó. Volviendo al lobby…');
    returnToLobby(true);
  }
}

function onJoinError(reason) {
  const MAP = {
    'not-found': 'No existe una sala con ese código. Verifica e intenta de nuevo.',
    'full':      'Esa sala ya está llena.',
    'self':      'No puedes unirte a tu propia sala.',
  };
  setJoinStatus(MAP[reason] || 'No se pudo unir a la sala.', 'error');
  connectBtn.disabled = false;
}

/* ══════════════════════════════════════════════════════
   INICIO / FIN DE PARTIDA
   ══════════════════════════════════════════════════════ */
function startGame(gameId) {
  const g = CX.games[gameId];
  if (!g) { console.error('Juego desconocido:', gameId); return; }

  selectedGame  = gameId;
  CX.activeGame = g;
  showScreen(g.screenId);
  g.start({ isHost, localPlayer: isHost ? 1 : 2 });
}

function returnToLobby(remote) {
  if (!remote) sendCtrl({ t: 'leave' });

  if (CX.activeGame) { try { CX.activeGame.stop(); } catch (e) {} }
  CX.activeGame = null;

  showScreen('lobby');
  resetLobbyUI();

  // Nueva sala con un código nuevo (o reconectar si el socket está caído)
  if (ws && ws.readyState === WebSocket.OPEN) createRoom();
  else initSocket();
}

function resetLobbyUI() {
  hostStatusEl.innerHTML =
    '<span class="spinner"></span> Esperando conexión de un amigo…';
  setJoinStatus('', '');
  joinStatusEl.classList.add('hidden');
  remoteInput.value   = '';
  connectBtn.disabled = false;
}

/* ══════════════════════════════════════════════════════
   UI DEL LOBBY
   ══════════════════════════════════════════════════════ */

// Selector de juego (lo decide el host)
gameSelectEl.addEventListener('click', e => {
  const opt = e.target.closest('.game-opt');
  if (!opt) return;
  selectedGame = opt.dataset.game;
  gameSelectEl.querySelectorAll('.game-opt').forEach(o =>
    o.classList.toggle('active', o === opt)
  );
  sendCtrl({ t: 'setgame', game: selectedGame });
});

// Botón conectar (invitado)
connectBtn.addEventListener('click', () => {
  const code = remoteInput.value.trim().toUpperCase();
  if (!code) { setJoinStatus('Escribe el código de la sala.', 'error'); return; }
  if (code === myCode) {
    setJoinStatus('No puedes unirte a tu propia sala.', 'error');
    return;
  }
  connectBtn.disabled = true;
  setJoinStatus('Uniéndote…', '');
  sendCtrl({ t: 'join', code });
});

remoteInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') connectBtn.click();
});

// Botón copiar
copyBtn.addEventListener('click', () => {
  if (!myCode) return;

  const restore = () => {
    copyBtn.classList.remove('btn--copied');
    copyBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="9" width="13" height="13" rx="2"/>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
      </svg> Copiar`;
  };
  const markCopied = () => {
    copyBtn.classList.add('btn--copied');
    copyBtn.textContent = '✓ Copiado';
    setTimeout(restore, 2000);
  };

  if (navigator.clipboard) {
    navigator.clipboard.writeText(myCode).then(markCopied).catch(() => fallbackCopy(myCode, markCopied));
  } else {
    fallbackCopy(myCode, markCopied);
  }
});

function fallbackCopy(text, cb) {
  const el = Object.assign(document.createElement('textarea'), {
    value: text,
    style: 'position:fixed;opacity:0',
  });
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  document.body.removeChild(el);
  cb();
}

// Botones "Salir" de cada juego
document.addEventListener('click', e => {
  if (e.target.closest('[data-exit]')) returnToLobby(false);
});

/* ══════════════════════════════════════════════════════
   HELPERS
   ══════════════════════════════════════════════════════ */
function setJoinStatus(msg, type) {
  joinStatusEl.textContent = msg;
  joinStatusEl.className    = 'status-msg';
  if (type) joinStatusEl.classList.add(type);
  joinStatusEl.classList.remove('hidden');
}

/* ══════════════════════════════════════════════════════
   BOOT
   ══════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', initSocket);
