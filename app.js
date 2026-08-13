/* ═══════════════════════════════════════════════════════
   GAME HUB — CAPA GENÉRICA (red P2P + lobby + enrutado)
   Vanilla JS · PeerJS (WebRTC)
   ═══════════════════════════════════════════════════════

   Contrato de un juego (se registra con CX.registerGame):
     {
       id:       'connect' | 'quoridor',
       screenId: 'connect-screen',       // id del <div class="screen">
       start({ isHost, localPlayer }),   // inicia y renderiza el juego
       onData(msg),                      // mensaje remoto ya parseado
       stop()                            // limpieza al volver al lobby
     }

   El juego envía acciones con CX.net.send({...}).
   Los mensajes de control internos usan el prefijo "__".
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
let peer         = null;
let conn         = null;
let isHost       = false;
let selectedGame = 'connect';
let helloTimer   = null;   // invitado: reenvía __hello hasta recibir __start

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
  send(obj) {
    if (conn && conn.open) conn.send(JSON.stringify(obj));
  },
};

function handleData(raw) {
  let msg;
  try {
    msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    console.warn('Datos inválidos:', raw);
    return;
  }

  // Mensajes de control de la capa genérica (handshake resiliente)
  if (msg.type === '__hello') {
    // HOST: el invitado está listo → confirma el juego y arranca
    CX.net.send({ type: '__start', game: selectedGame });
    if (!CX.activeGame) startGame(selectedGame);
    return;
  }
  if (msg.type === '__start') {
    // INVITADO: el host confirmó el juego
    if (helloTimer) { clearInterval(helloTimer); helloTimer = null; }
    if (!CX.activeGame) startGame(msg.game);
    return;
  }
  if (msg.type === '__return') { returnToLobby(true); return; }

  // El resto se enruta al juego activo
  if (CX.activeGame) CX.activeGame.onData(msg);
}

/* ══════════════════════════════════════════════════════
   CICLO DE VIDA DE LA CONEXIÓN
   ══════════════════════════════════════════════════════ */
function attachConn(c) {
  conn = c;
  c.on('data', handleData);
  c.on('close', onConnLost);
  c.on('error', err => { console.warn('Conn error:', err); onConnLost(); });
}

function onConnLost() {
  if (CX.activeGame) {
    alert('Se perdió la conexión con tu oponente. Volviendo al lobby…');
    returnToLobby(false);
  }
}

/* ══════════════════════════════════════════════════════
   PEERJS
   ══════════════════════════════════════════════════════ */
function initPeer() {
  peer = new Peer(undefined, {
    debug: 0,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        /* Servidores TURN (relevo) para redes con NAT restrictivo/firewall,
           donde una conexión P2P directa no es posible. Sin esto, conectar
           con alguien en otra red suele quedarse colgado.
           OpenRelay (metered.ca) es gratuito y de mejor esfuerzo — para
           partidas confiables conviene usar credenciales TURN propias. */
        { urls: 'turn:openrelay.metered.ca:80',                 username: 'openrelayproject', credential: 'openrelayproject' },
        { urls: 'turn:openrelay.metered.ca:443',                username: 'openrelayproject', credential: 'openrelayproject' },
        { urls: 'turn:openrelay.metered.ca:443?transport=tcp',  username: 'openrelayproject', credential: 'openrelayproject' },
      ],
    },
  });

  peer.on('open', id => {
    myPeerIdEl.textContent = id;
    copyBtn.disabled = false;
    isHost = true;          // por defecto host, hasta que se una a otro
  });

  peer.on('error', err => {
    console.error('PeerJS error:', err);
    const msg = err.type === 'peer-unavailable'
      ? 'No se encontró ese ID. Verifica e intenta de nuevo.'
      : `Error de conexión: ${err.message || err.type}`;
    setJoinStatus(msg, 'error');
    connectBtn.disabled = false;
  });

  // HOST: recibe conexión entrante
  peer.on('connection', incoming => {
    if (conn) { incoming.close(); return; }  // ya hay una partida
    incoming.on('open', () => {
      attachConn(incoming);
      hostStatusEl.innerHTML =
        '<span style="color:#3fb950">✓</span> ¡Conectado! Iniciando partida…';
      // No arranca aquí: espera el __hello del invitado y responde con
      // __start (evita la carrera si el invitado aún no escucha datos).
    });
  });
}

/* CLIENTE: conectar al host */
function connectToHost(hostId) {
  if (!peer || !hostId.trim()) return;

  connectBtn.disabled = true;
  setJoinStatus('Conectando…', '');

  const c = peer.connect(hostId.trim(), { reliable: true });
  isHost = false;

  // Si la conexión no abre en 20 s, informar en vez de colgarse
  const timeout = setTimeout(() => {
    if (!c.open) {
      try { c.close(); } catch (e) {}
      setJoinStatus('No se pudo establecer la conexión (red o firewall). Intenta de nuevo o desde otra red.', 'error');
      connectBtn.disabled = false;
    }
  }, 20000);

  c.on('open', () => {
    clearTimeout(timeout);
    attachConn(c);
    setJoinStatus('¡Conectado! Iniciando partida…', 'success');
    // Handshake: pide el juego al host hasta recibir __start.
    // Reintentar cubre el caso en que el host aún no escuchaba datos.
    CX.net.send({ type: '__hello' });
    if (helloTimer) clearInterval(helloTimer);
    helloTimer = setInterval(() => {
      if (CX.activeGame) { clearInterval(helloTimer); helloTimer = null; return; }
      CX.net.send({ type: '__hello' });
    }, 500);
  });

  c.on('error', () => {
    clearTimeout(timeout);
    setJoinStatus('No se pudo conectar. ¿Es el ID correcto?', 'error');
    connectBtn.disabled = false;
  });
}

/* ══════════════════════════════════════════════════════
   INICIO / FIN DE PARTIDA
   ══════════════════════════════════════════════════════ */
function startGame(gameId) {
  const g = CX.games[gameId];
  if (!g) { console.error('Juego desconocido:', gameId); return; }

  selectedGame   = gameId;
  CX.activeGame  = g;
  showScreen(g.screenId);
  g.start({ isHost, localPlayer: isHost ? 1 : 2 });
}

function returnToLobby(remote) {
  if (!remote) CX.net.send({ type: '__return' });

  if (helloTimer) { clearInterval(helloTimer); helloTimer = null; }

  if (CX.activeGame) { try { CX.activeGame.stop(); } catch (e) {} }
  CX.activeGame = null;

  if (conn) { try { conn.close(); } catch (e) {} conn = null; }
  if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }

  showScreen('lobby');

  hostStatusEl.innerHTML =
    '<span class="spinner"></span> Esperando conexión de un amigo…';
  setJoinStatus('', '');
  joinStatusEl.classList.add('hidden');
  remoteInput.value      = '';
  connectBtn.disabled    = false;
  myPeerIdEl.textContent = 'Generando ID…';
  copyBtn.disabled       = true;

  initPeer();
}

/* ══════════════════════════════════════════════════════
   UI DEL LOBBY
   ══════════════════════════════════════════════════════ */

// Selector de juego
gameSelectEl.addEventListener('click', e => {
  const opt = e.target.closest('.game-opt');
  if (!opt) return;
  selectedGame = opt.dataset.game;
  gameSelectEl.querySelectorAll('.game-opt').forEach(o =>
    o.classList.toggle('active', o === opt)
  );
});

// Botón conectar
connectBtn.addEventListener('click', () => {
  const id = remoteInput.value.trim();
  if (!id) { setJoinStatus('Por favor ingresa un ID de jugador.', 'error'); return; }
  if (peer && id === peer.id) {
    setJoinStatus('No puedes conectarte a ti mismo.', 'error');
    return;
  }
  connectToHost(id);
});

remoteInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') connectBtn.click();
});

// Botón copiar
copyBtn.addEventListener('click', () => {
  const id = myPeerIdEl.textContent;
  if (!id || id === 'Generando ID…') return;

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
    navigator.clipboard.writeText(id).then(markCopied).catch(() => fallbackCopy(id, markCopied));
  } else {
    fallbackCopy(id, markCopied);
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
document.addEventListener('DOMContentLoaded', initPeer);
