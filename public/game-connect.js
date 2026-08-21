/* ═══════════════════════════════════════════════════════
   CONNECT X — módulo de juego (4 en línea)
   Se registra en CX.games vía CX.registerGame().
   ═══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ─── Constantes ───────────────────────────────────── */
  const ROWS = 6, COLS = 7, WIN_LEN = 4;
  const P1 = 1, P2 = 2;   // P1 host/rojo · P2 invitado/amarillo

  /* ─── Estado ───────────────────────────────────────── */
  let board       = [];
  let currentTurn = P1;
  let localPlayer = null;
  let gameActive  = false;
  let scores      = { [P1]: 0, [P2]: 0 };
  let lastHoveredCol = -1;

  /* ─── DOM ──────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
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

  /* Listeners registrados una sola vez */
  boardEl.addEventListener('click',      onBoardClick);
  boardEl.addEventListener('mousemove',  onBoardMouseMove,  { passive: true });
  boardEl.addEventListener('mouseleave', onBoardMouseLeave, { passive: true });
  restartBtn.addEventListener('click', () => {
    CX.net.send({ type: 'restart' });
    resetBoard();
  });

  /* ══════════════════════════════════════════════════════
     CONTRATO DEL MÓDULO
     ══════════════════════════════════════════════════════ */
  function start({ localPlayer: lp }) {
    localPlayer = lp;
    scores = { [P1]: 0, [P2]: 0 };
    resetBoard();
  }

  function onData(data) {
    switch (data.type) {
      case 'move':    if (gameActive) applyMove(data.column, false); break;
      case 'restart': resetBoard(); break;
    }
  }

  function stop() {
    gameActive  = false;
    board       = [];
    localPlayer = null;
    resultOverlay.classList.add('hidden');
  }

  /* ══════════════════════════════════════════════════════
     TABLERO
     ══════════════════════════════════════════════════════ */
  function resetBoard() {
    board       = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
    currentTurn = P1;
    gameActive  = true;
    resultOverlay.classList.add('hidden');
    renderBoard();
    updateHUD();
  }

  function renderBoard() {
    boardEl.innerHTML       = '';
    colIndicators.innerHTML = '';

    for (let c = 0; c < COLS; c++) {
      const arrow = document.createElement('div');
      arrow.className   = 'col-arrow';
      arrow.dataset.col = c;
      arrow.innerHTML   = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="2.5"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 5v14M5 12l7 7 7-7"/></svg>`;
      colIndicators.appendChild(arrow);
    }

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = document.createElement('div');
        cell.className   = 'cell';
        cell.dataset.row = r;
        cell.dataset.col = c;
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
     HUD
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

    if (gameActive && localPlayer !== null && currentTurn === localPlayer) {
      boardEl.classList.remove('disabled');
    } else {
      boardEl.classList.add('disabled');
    }
  }

  /* ══════════════════════════════════════════════════════
     INTERACCIÓN
     ══════════════════════════════════════════════════════ */
  function getColFromEvent(e) {
    const boardRect = boardEl.getBoundingClientRect();
    const xInBoard  = e.clientX - boardRect.left;
    const cells = boardEl.querySelectorAll('.cell[data-row="0"]');
    for (let c = 0; c < cells.length; c++) {
      const cellRect = cells[c].getBoundingClientRect();
      if (xInBoard >= cellRect.left - boardRect.left &&
          xInBoard <= cellRect.right - boardRect.left) {
        return c;
      }
    }
    const firstRect = cells[0].getBoundingClientRect();
    if (xInBoard < firstRect.left - boardRect.left) return 0;
    return COLS - 1;
  }

  function onBoardClick(e) {
    if (!gameActive || localPlayer === null) return;
    if (currentTurn !== localPlayer) return;
    if (boardEl.classList.contains('disabled')) return;
    applyMove(getColFromEvent(e), true);
  }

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
     LÓGICA DE JUGADA
     ══════════════════════════════════════════════════════ */
  function applyMove(col, isLocal) {
    if (!gameActive) return;
    const row = getAvailableRow(col);
    if (row === -1) return;

    const player = currentTurn;
    board[row][col] = player;
    setCellClass(row, col, player);

    if (isLocal) CX.net.send({ type: 'move', column: col });

    const winCells = checkWin(row, col, player);
    if (winCells) {
      gameActive = false;
      scores[player]++;
      setTimeout(() => { highlightWinCells(winCells); showResult('win', player); updateHUD(); }, 420);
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
    for (let r = ROWS - 1; r >= 0; r--) if (board[r][col] === 0) return r;
    return -1;
  }

  const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];

  function checkWin(row, col, player) {
    for (const [dr, dc] of DIRECTIONS) {
      const cells = [[row, col]];
      let r = row + dr, c = col + dc;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === player) {
        cells.push([r, c]); r += dr; c += dc;
      }
      r = row - dr; c = col - dc;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === player) {
        cells.push([r, c]); r -= dr; c -= dc;
      }
      if (cells.length >= WIN_LEN) return cells;
    }
    return null;
  }

  function checkDraw() { return board[0].every(cell => cell !== 0); }

  /* ══════════════════════════════════════════════════════
     RESULTADO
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

  /* ─── Registro ─────────────────────────────────────── */
  CX.registerGame({
    id: 'connect',
    screenId: 'connect-screen',
    start, onData, stop,
  });
})();
