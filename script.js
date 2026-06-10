/* ═══════════════════════════════════════════════════════
   CONNECT X — GAME SCRIPT  (fixed)
   Vanilla JS · PeerJS P2P Multiplayer
   ═══════════════════════════════════════════════════════ */

'use strict';

/* ─── Constants ──────────────────────────────────────── */
const ROWS    = 6;
const COLS    = 7;
const WIN_LEN = 4;
const P1      = 1;   // host  → rojo
const P2      = 2;   // guest → amarillo

/* ─── State ──────────────────────────────────────────── */
let peer        = null;
let conn        = null;
let isHost      = false;

let board       = [];
let currentTurn = P1;
let localPlayer = null;
let gameActive  = false;
let scores      = { [P1]: 0, [P2]: 0 };

/* ─── DOM refs ───────────────────────────────────────── */
const $  = id => document.getElementById(id);

const lobbyEl       = $('lobby');
const gameScreenEl  = $('game-screen');
const myPeerIdEl    = $('my-peer-id');
const copyBtn       = $('copy-btn');
const remoteInput   = $('remote-id-input');
const connectBtn    = $('connect-btn');
const hostStatusEl  = $('host-status');
const joinStatusEl  = $('join-status');
const boardEl       = $('board');
const colIndicators = $('col-indicators');
const turnDiscEl    = $('turn-disc');
const turnTextEl    = $('turn-text');
const hudP1         = $('hud-p1');
const hudP2         = $('hud-p2');
const scoreP1El     = $('score-p1');
const scoreP2El     = $('score-p2');
const resultOverlay = $('result-overlay');
const resultIcon    = $('result-icon');
const resultTitle   = $('result-title');
const resultMsg     = $('result-msg');
const restartBtn    = $('restart-btn');

/* ══════════════════════════════════════════════════════
   FIX #2: Register board listeners ONCE here, not inside renderBoard()
   ══════════════════════════════════════════════════════ */
boardEl.addEventListener('click',       onBoardClick);
boardEl.addEventListener('mousemove',   onBoardMouseMove,  { passive: true });
boardEl.addEventListener('mouseleave',  onBoardMouseLeave, { passive: true });

/* ══════════════════════════════════════════════════════
   PEERJS INITIALISATION
   ══════════════════════════════════════════════════════ */
function initPeer() {
  peer = new Peer(undefined, {
    debug: 0,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
      ]
    }
  });

  peer.on('open', id => {
    myPeerIdEl.textContent = id;
    copyBtn.disabled = false;
    isHost      = true;
    localPlayer = P1;
  });

  peer.on('error', err => {
    console.error('PeerJS error:', err);
    const msg = err.type === 'peer-unavailable'
      ? 'No se encontró ese ID. Verifica e intenta de nuevo.'
      : `Error de conexión: ${err.message || err.type}`;
    setJoinStatus(msg, 'error');
    connectBtn.disabled = false;
  });

  // Host: receive incoming connection
  peer.on('connection', incoming => {
    if (conn) { incoming.close(); return; }
    conn = incoming;
    hostStatusEl.innerHTML = '<span style="color:#3fb950">✓</span> ¡Conectado! Iniciando partida…';
    /* FIX #3: setupConnection called once, after 'open' fires on the incoming conn */
    conn.on('open', () => setupConnection());
  });
}

/* ──────────────────────────────────────────────────────
   CLIENT: Connect to host
────────────────────────────────────────────────────── */
function connectToHost(hostId) {
  if (!peer || !hostId.trim()) return;

  connectBtn.disabled = true;
  setJoinStatus('Conectando…', '');

  /* FIX #3: create connection, wait for 'open', then setup once */
  conn        = peer.connect(hostId.trim(), { reliable: true });
  isHost      = false;
  localPlayer = P2;

  conn.on('open', () => {
    setJoinStatus('¡Conectado! Iniciando partida…', 'success');
    setupConnection();
  });

  conn.on('error', err => {
    setJoinStatus('No se pudo conectar. ¿Es el ID correcto?', 'error');
    connectBtn.disabled = false;
    conn = null;
  });
}

/* ──────────────────────────────────────────────────────
   Connection shared setup — called exactly once per side
────────────────────────────────────────────────────── */
function setupConnection() {
  conn.on('data',  onReceiveData);

  conn.on('close', () => {
    if (gameScreenEl.classList.contains('active')) {
      alert('Tu oponente se ha desconectado. Volviendo al lobby…');
      resetToLobby();
    }
  });

  conn.on('error', err => {
    console.warn('Connection error:', err);
    alert('Se perdió la conexión. Volviendo al lobby…');
    resetToLobby();
  });

  setTimeout(startGame, 400);
}

/* ══════════════════════════════════════════════════════
   DATA MESSAGES
   ══════════════════════════════════════════════════════ */
function sendData(obj) {
  if (conn && conn.open) {
    conn.send(JSON.stringify(obj));
  }
}

function onReceiveData(rawData) {
  let data;
  try {
    data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
  } catch(e) {
    console.warn('Bad data received:', rawData);
    return;
  }

  switch (data.type) {
    case 'move':
      if (gameActive) applyMove(data.column, false);
      break;
    case 'restart':
      resetBoard();
      break;
  }
}

/* ══════════════════════════════════════════════════════
   GAME SETUP
   ══════════════════════════════════════════════════════ */
function startGame() {
  lobbyEl.classList.remove('active');
  gameScreenEl.classList.add('active');
  resetBoard();
}

function resetBoard() {
  board       = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  currentTurn = P1;
  gameActive  = true;

  resultOverlay.classList.add('hidden');
  renderBoard();
  updateHUD();
}

/* ══════════════════════════════════════════════════════
   BOARD RENDERING  (FIX #2: no longer attaches listeners)
   ══════════════════════════════════════════════════════ */
function renderBoard() {
  boardEl.innerHTML       = '';
  colIndicators.innerHTML = '';

  // Column arrows
  for (let c = 0; c < COLS; c++) {
    const arrow = document.createElement('div');
    arrow.className    = 'col-arrow';
    arrow.dataset.col  = c;
    arrow.innerHTML    = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="2.5"
      stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 5v14M5 12l7 7 7-7"/>
    </svg>`;
    colIndicators.appendChild(arrow);
  }

  // Cells
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = document.createElement('div');
      cell.className    = 'cell';
      cell.dataset.row  = r;
      cell.dataset.col  = c;

      const v = board[r][c];
      if (v === P1) cell.classList.add('p1');
      if (v === P2) cell.classList.add('p2');

      boardEl.appendChild(cell);
    }
  }
}

function setCellClass(row, col, player) {
  const cell = boardEl.children[row * COLS + col];
  if (!cell) return;
  cell.classList.remove('p1', 'p2');
  if (player === P1) cell.classList.add('p1');
  if (player === P2) cell.classList.add('p2');
}

function highlightWinCells(cells) {
  cells.forEach(([r, c]) => {
    const cell = boardEl.children[r * COLS + c];
    if (cell) cell.classList.add('win-cell');
  });
}

/* ══════════════════════════════════════════════════════
   HUD UPDATE
   ══════════════════════════════════════════════════════ */
function updateHUD() {
  if (currentTurn === P1) {
    turnDiscEl.style.background = 'var(--p1)';
    turnDiscEl.style.boxShadow  = '0 0 10px var(--p1-glow)';
    turnTextEl.textContent      = 'Turno de J1';
    hudP1.classList.add('active-turn');
    hudP2.classList.remove('active-turn');
  } else {
    turnDiscEl.style.background = 'var(--p2)';
    turnDiscEl.style.boxShadow  = '0 0 10px var(--p2-glow)';
    turnTextEl.textContent      = 'Turno de J2';
    hudP2.classList.add('active-turn');
    hudP1.classList.remove('active-turn');
  }

  scoreP1El.textContent = scores[P1];
  scoreP2El.textContent = scores[P2];

  /* FIX #4: pointer-events driven by class, localPlayer guard added */
  if (gameActive && localPlayer !== null && currentTurn === localPlayer) {
    boardEl.classList.remove('disabled');
  } else {
    boardEl.classList.add('disabled');
  }
}

/* ══════════════════════════════════════════════════════
   BOARD INTERACTIONS
   ══════════════════════════════════════════════════════ */

/* FIX #1: Read real cell size from a rendered cell's bounding rect,
   not from CSS custom properties that contain clamp() expressions. */
function getColFromEvent(e) {
  const boardRect = boardEl.getBoundingClientRect();
  const xInBoard  = e.clientX - boardRect.left;

  // Derive column by comparing against each cell's actual rendered rect
  const cells = boardEl.querySelectorAll('.cell[data-row="0"]');
  for (let c = 0; c < cells.length; c++) {
    const cellRect = cells[c].getBoundingClientRect();
    if (xInBoard >= cellRect.left - boardRect.left &&
        xInBoard <= cellRect.right - boardRect.left) {
      return c;
    }
  }

  // Fallback: clamp to nearest edge column
  const firstRect = cells[0].getBoundingClientRect();
  const lastRect  = cells[cells.length - 1].getBoundingClientRect();
  if (xInBoard < firstRect.left - boardRect.left) return 0;
  return COLS - 1;
}

function onBoardClick(e) {
  /* FIX #4: guard localPlayer being null */
  if (!gameActive || localPlayer === null) return;
  if (currentTurn !== localPlayer) return;
  if (boardEl.classList.contains('disabled')) return;

  const col = getColFromEvent(e);
  applyMove(col, true);
}

let lastHoveredCol = -1;

function onBoardMouseMove(e) {
  if (!gameActive || localPlayer === null || currentTurn !== localPlayer) return;
  const col = getColFromEvent(e);
  if (col === lastHoveredCol) return;
  lastHoveredCol = col;

  Array.from(colIndicators.children).forEach((arrow, i) => {
    arrow.classList.toggle('highlighted', i === col);
  });
}

function onBoardMouseLeave() {
  lastHoveredCol = -1;
  Array.from(colIndicators.children).forEach(a => a.classList.remove('highlighted'));
}

/* ══════════════════════════════════════════════════════
   MOVE LOGIC
   ══════════════════════════════════════════════════════ */
function applyMove(col, isLocal) {
  if (!gameActive) return;

  const row = getAvailableRow(col);
  if (row === -1) return; // column full

  const player = currentTurn;
  board[row][col] = player;
  setCellClass(row, col, player);

  if (isLocal) sendData({ type: 'move', column: col });

  const winCells = checkWin(row, col, player);
  if (winCells) {
    gameActive = false;
    scores[player]++;
    setTimeout(() => {
      highlightWinCells(winCells);
      showResult('win', player);
      updateHUD();
    }, 420);
    return;
  }

  if (checkDraw()) {
    gameActive = false;
    setTimeout(() => showResult('draw', 0), 420);
    return;
  }

  currentTurn = (player === P1) ? P2 : P1;
  updateHUD();
}

function getAvailableRow(col) {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) return r;
  }
  return -1;
}

/* ══════════════════════════════════════════════════════
   WIN / DRAW DETECTION
   ══════════════════════════════════════════════════════ */
const DIRECTIONS = [
  [0,  1],
  [1,  0],
  [1,  1],
  [1, -1],
];

function checkWin(row, col, player) {
  for (const [dr, dc] of DIRECTIONS) {
    const cells = [[row, col]];

    let r = row + dr, c = col + dc;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === player) {
      cells.push([r, c]);
      r += dr; c += dc;
    }
    r = row - dr; c = col - dc;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === player) {
      cells.push([r, c]);
      r -= dr; c -= dc;
    }

    if (cells.length >= WIN_LEN) return cells;
  }
  return null;
}

function checkDraw() {
  return board[0].every(cell => cell !== 0);
}

/* ══════════════════════════════════════════════════════
   RESULT OVERLAY
   ══════════════════════════════════════════════════════ */
function showResult(type, player) {
  resultOverlay.classList.remove('hidden');

  if (type === 'win') {
    resultIcon.className    = `result-icon ${player === P1 ? 'p1' : 'p2'}`;
    resultIcon.textContent  = player === P1 ? '🔴' : '🟡';
    resultTitle.textContent = player === localPlayer ? '¡Ganaste! 🎉' : 'Perdiste 😢';
    resultMsg.textContent   = `Jugador ${player} ha ganado la partida`;
  } else {
    resultIcon.className    = 'result-icon draw';
    resultIcon.textContent  = '🤝';
    resultTitle.textContent = '¡Empate!';
    resultMsg.textContent   = 'Nadie pudo conectar 4';
  }
}

/* ══════════════════════════════════════════════════════
   RESTART
   ══════════════════════════════════════════════════════ */
restartBtn.addEventListener('click', () => {
  sendData({ type: 'restart' });
  resetBoard();
});

/* ══════════════════════════════════════════════════════
   COPY BUTTON
   ══════════════════════════════════════════════════════ */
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
    style: 'position:fixed;opacity:0'
  });
  document.body.appendChild(el);
  el.select();
  document.execCommand('copy');
  document.body.removeChild(el);
  cb();
}

/* ══════════════════════════════════════════════════════
   CONNECT BUTTON
   ══════════════════════════════════════════════════════ */
connectBtn.addEventListener('click', () => {
  const id = remoteInput.value.trim();
  if (!id) {
    setJoinStatus('Por favor ingresa un ID de jugador.', 'error');
    return;
  }
  if (peer && id === peer.id) {
    setJoinStatus('No puedes conectarte a ti mismo.', 'error');
    return;
  }
  connectToHost(id);
});

remoteInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') connectBtn.click();
});

/* ══════════════════════════════════════════════════════
   HELPERS
   ══════════════════════════════════════════════════════ */
function setJoinStatus(msg, type) {
  joinStatusEl.textContent = msg;
  joinStatusEl.className   = 'status-msg';
  if (type) joinStatusEl.classList.add(type);
  joinStatusEl.classList.remove('hidden');
}

function resetToLobby() {
  if (conn) { try { conn.close(); } catch(e) {} conn = null; }

  gameScreenEl.classList.remove('active');
  lobbyEl.classList.add('active');
  resultOverlay.classList.add('hidden');

  gameActive  = false;
  board       = [];
  localPlayer = null;
  scores      = { [P1]: 0, [P2]: 0 };
  scoreP1El.textContent = '0';
  scoreP2El.textContent = '0';

  hostStatusEl.innerHTML = '<span class="spinner"></span> Esperando conexión de un amigo…';
  setJoinStatus('', '');
  joinStatusEl.classList.add('hidden');
  remoteInput.value   = '';
  connectBtn.disabled = false;

  if (peer) { try { peer.destroy(); } catch(e) {} peer = null; }
  myPeerIdEl.textContent = 'Generando ID…';
  copyBtn.disabled = true;

  initPeer();
}

/* ══════════════════════════════════════════════════════
   BOOT
   ══════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', initPeer);
