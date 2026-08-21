/* ═══════════════════════════════════════════════════════
   DAMAS — módulo de juego (2 jugadores)
   Tablero 8×8 · 12 fichas por jugador sobre casillas oscuras.

   Reglas:
     · Los hombres avanzan en diagonal 1 casilla (J1 sube, J2 baja).
     · Captura saltando por encima de una ficha rival a la casilla
       vacía siguiente. Los hombres capturan sólo hacia adelante;
       las damas (coronadas) en las cuatro diagonales.
     · La captura es OBLIGATORIA y el multi-salto continúa mientras
       la misma ficha pueda seguir capturando.
     · Al llegar a la última fila la ficha corona (dama). Si corona
       durante un salto, el turno termina.
     · Gana quien captura todas las fichas rivales o deja al rival
       sin movimientos posibles.

   Igual que Connect/Quoridor, ambos peers ejecutan la MISMA lógica
   determinista; sólo se transmite la jugada completa como un camino
   de casillas ('move' con path) o 'restart'.
   ═══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ─── Constantes ───────────────────────────────────── */
  const N = 8;
  const P1 = 1, P2 = 2;
  const EMPTY = 0, P1_MAN = 1, P2_MAN = 2, P1_KING = 3, P2_KING = 4;
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  /* ─── Estado ───────────────────────────────────────── */
  let board       = [];
  let currentTurn = P1;
  let localPlayer = null;
  let gameActive  = false;
  let selected    = null;   // [r,c] de la ficha seleccionada
  let legalDests  = [];      // [{ to:[r,c], captured:[r,c]|null }]
  let moveSeq     = null;    // camino en curso [[r,c], …] durante el multi-salto
  let built       = false;
  let cellEls     = [];      // [r][c] → elemento .d-cell

  /* ─── DOM ──────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
  const boardEl    = $('d-board');
  const turnDiscEl = $('d-turn-disc');
  const turnTextEl = $('d-turn-text');
  const hudP1      = $('d-hud-p1');
  const hudP2      = $('d-hud-p2');
  const countP1El  = $('d-count-p1');
  const countP2El  = $('d-count-p2');
  const overlay    = $('d-result-overlay');
  const resIcon    = $('d-result-icon');
  const resTitle   = $('d-result-title');
  const resMsg     = $('d-result-msg');
  const restartBtn = $('d-restart-btn');

  restartBtn.addEventListener('click', () => {
    CX.net.send({ type: 'restart' });
    resetGame();
  });

  /* ══════════════════════════════════════════════════════
     CONTRATO DEL MÓDULO
     ══════════════════════════════════════════════════════ */
  function start({ localPlayer: lp }) {
    localPlayer = lp;
    if (!built) buildBoard();
    resetGame();
  }

  function onData(data) {
    switch (data.type) {
      case 'move':    applyRemotePath(data.path); break;
      case 'restart': resetGame(); break;
    }
  }

  function stop() {
    gameActive  = false;
    localPlayer = null;
    selected    = null;
    moveSeq     = null;
    legalDests  = [];
    overlay.classList.add('hidden');
  }

  /* ══════════════════════════════════════════════════════
     HELPERS DE PIEZAS
     ══════════════════════════════════════════════════════ */
  const inBoard  = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
  const ownerOf  = v => v === 0 ? 0 : ((v === P1_MAN || v === P1_KING) ? P1 : P2);
  const isKing   = v => v === P1_KING || v === P2_KING;
  const makeKing = p => p === P1 ? P1_KING : P2_KING;
  const other    = p => p === P1 ? P2 : P1;

  function moveDirs(v) {
    if (isKing(v)) return DIAG;                              // dama: 4 diagonales
    return ownerOf(v) === P1 ? [[-1, -1], [-1, 1]]           // hombre J1: sube
                             : [[1, -1], [1, 1]];            // hombre J2: baja
  }

  // Capturas disponibles desde (r,c): salto de 2 sobre un rival adyacente.
  function capturesFrom(r, c) {
    const v = board[r][c]; if (v === 0) return [];
    const player = ownerOf(v); const res = [];
    for (const [dr, dc] of moveDirs(v)) {
      const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
      if (inBoard(lr, lc) && board[lr][lc] === 0 && inBoard(mr, mc)) {
        const mid = board[mr][mc];
        if (mid !== 0 && ownerOf(mid) !== player) res.push({ to: [lr, lc], captured: [mr, mc] });
      }
    }
    return res;
  }

  // Movimientos simples (sin captura) desde (r,c).
  function simpleFrom(r, c) {
    const v = board[r][c]; if (v === 0) return [];
    const res = [];
    for (const [dr, dc] of moveDirs(v)) {
      const nr = r + dr, nc = c + dc;
      if (inBoard(nr, nc) && board[nr][nc] === 0) res.push({ to: [nr, nc], captured: null });
    }
    return res;
  }

  function hasAnyCapture(player) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++)
      if (ownerOf(board[r][c]) === player && capturesFrom(r, c).length) return true;
    return false;
  }

  function hasAnyMove(player) {
    if (hasAnyCapture(player)) return true;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++)
      if (ownerOf(board[r][c]) === player && simpleFrom(r, c).length) return true;
    return false;
  }

  // Aplica un salto (muta el tablero). Devuelve { captured, promoted }.
  function applyHop(from, to) {
    const [fr, fc] = from, [tr, tc] = to;
    let v = board[fr][fc];
    board[fr][fc] = 0;
    let captured = null;
    if (Math.abs(tr - fr) === 2) {
      const mr = (fr + tr) / 2, mc = (fc + tc) / 2;
      captured = [mr, mc];
      board[mr][mc] = 0;
    }
    let promoted = false; const p = ownerOf(v);
    if (!isKing(v) && ((p === P1 && tr === 0) || (p === P2 && tr === N - 1))) {
      v = makeKing(p); promoted = true;
    }
    board[tr][tc] = v;
    return { captured, promoted };
  }

  /* ══════════════════════════════════════════════════════
     REINICIO
     ══════════════════════════════════════════════════════ */
  function resetGame() {
    board = Array.from({ length: N }, () => Array(N).fill(0));
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if ((r + c) % 2 === 1) {              // sólo casillas oscuras
        if (r < 3)      board[r][c] = P2_MAN;   // 3 filas de arriba → J2
        else if (r > 4) board[r][c] = P1_MAN;   // 3 filas de abajo → J1
      }
    }
    currentTurn = P1;
    gameActive  = true;
    selected    = null;
    moveSeq     = null;
    legalDests  = [];
    overlay.classList.add('hidden');
    render();
  }

  /* ══════════════════════════════════════════════════════
     CONSTRUCCIÓN DEL TABLERO (una sola vez)
     ══════════════════════════════════════════════════════ */
  function buildBoard() {
    boardEl.innerHTML = '';
    cellEls = [];
    for (let r = 0; r < N; r++) {
      cellEls[r] = [];
      for (let c = 0; c < N; c++) {
        const cell = document.createElement('div');
        cell.className = 'd-cell ' + (((r + c) % 2 === 1) ? 'dark' : 'light');
        cell.dataset.r = r; cell.dataset.c = c;
        boardEl.appendChild(cell);
        cellEls[r][c] = cell;
      }
    }
    boardEl.addEventListener('click', onBoardClick);
    built = true;
  }

  /* ══════════════════════════════════════════════════════
     INTERACCIÓN
     ══════════════════════════════════════════════════════ */
  function myTurn() {
    return gameActive && localPlayer !== null && currentTurn === localPlayer;
  }

  function onBoardClick(e) {
    if (!myTurn()) return;
    const cell = e.target.closest('.d-cell'); if (!cell) return;
    const r = +cell.dataset.r, c = +cell.dataset.c;

    // ¿La casilla es un destino legal de la ficha seleccionada?
    const dest = selected && legalDests.find(d => d.to[0] === r && d.to[1] === c);
    if (dest) { doHop([selected[0], selected[1]], [r, c], dest.captured); return; }

    // Durante un multi-salto obligatorio no se puede cambiar de ficha.
    if (moveSeq) return;

    // Seleccionar una ficha propia.
    if (ownerOf(board[r][c]) === currentTurn) {
      const forced = hasAnyCapture(currentTurn);
      const caps   = capturesFrom(r, c);
      if (forced && caps.length === 0) return;   // hay captura obligatoria en otra ficha
      selected   = [r, c];
      legalDests = forced ? caps : simpleFrom(r, c);
    } else {
      selected = null; legalDests = [];
    }
    render();
  }

  function doHop(from, to, captured) {
    const { promoted } = applyHop(from, to);
    if (!moveSeq) moveSeq = [[from[0], from[1]]];
    moveSeq.push([to[0], to[1]]);

    // El multi-salto continúa sólo si fue captura y la ficha no coronó.
    const more = (captured && !promoted) ? capturesFrom(to[0], to[1]) : [];
    if (more.length) {
      selected   = [to[0], to[1]];
      legalDests = more;
      render();
      return;                         // sigue el mismo turno
    }

    // Fin de la jugada: transmitir el camino completo y cerrar el turno.
    CX.net.send({ type: 'move', path: moveSeq });
    finishMove();
  }

  // Aplica la jugada del rival (camino completo).
  function applyRemotePath(path) {
    if (!gameActive || !Array.isArray(path) || path.length < 2) return;
    for (let i = 0; i < path.length - 1; i++) applyHop(path[i], path[i + 1]);
    finishMove();
  }

  function finishMove() {
    const mover = currentTurn;
    selected = null; moveSeq = null; legalDests = [];

    // ¿El rival se quedó sin movimientos (sin fichas o ahogado)?
    if (!hasAnyMove(other(mover))) {
      gameActive = false;
      render();
      setTimeout(() => showResult(mover), 260);
      return;
    }
    currentTurn = other(mover);
    render();
  }

  /* ══════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════ */
  function render() {
    const selKey   = selected ? selected[0] + ',' + selected[1] : '';
    const legalSet = new Set(legalDests.map(d => d.to[0] + ',' + d.to[1]));
    const forced   = (gameActive && currentTurn === localPlayer) ? hasAnyCapture(currentTurn) : false;
    const mine     = myTurn();

    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const cell = cellEls[r][c]; const v = board[r][c];
      cell.className = 'd-cell ' + (((r + c) % 2 === 1) ? 'dark' : 'light');
      if (v === P1_MAN || v === P1_KING) cell.classList.add('p1');
      if (v === P2_MAN || v === P2_KING) cell.classList.add('p2');
      if (isKing(v)) cell.classList.add('king');
      if (selKey === r + ',' + c) cell.classList.add('sel');
      if (legalSet.has(r + ',' + c)) cell.classList.add('legal');
      // Cursor de "seleccionable" en tus fichas jugables.
      if (mine && !moveSeq && ownerOf(v) === currentTurn && (!forced || capturesFrom(r, c).length)) {
        cell.classList.add('selectable');
      }
    }

    boardEl.classList.toggle('disabled', !mine);
    updateHUD();
  }

  function updateCounts() {
    let a = 0, b = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const o = ownerOf(board[r][c]); if (o === P1) a++; else if (o === P2) b++;
    }
    countP1El.textContent = a;
    countP2El.textContent = b;
  }

  function updateHUD() {
    updateCounts();
    if (currentTurn === P1) {
      turnDiscEl.style.background = 'var(--p1)';
      turnDiscEl.style.boxShadow  = '0 0 10px var(--p1-glow)';
      turnTextEl.textContent      = 'Turno de J1';
      hudP1.classList.add('active-turn'); hudP2.classList.remove('active-turn');
    } else {
      turnDiscEl.style.background = 'var(--p2)';
      turnDiscEl.style.boxShadow  = '0 0 10px var(--p2-glow)';
      turnTextEl.textContent      = 'Turno de J2';
      hudP2.classList.add('active-turn'); hudP1.classList.remove('active-turn');
    }
  }

  /* ══════════════════════════════════════════════════════
     RESULTADO
     ══════════════════════════════════════════════════════ */
  function showResult(winner) {
    overlay.classList.remove('hidden');
    resIcon.className   = `result-icon ${winner === P1 ? 'p1' : 'p2'}`;
    resIcon.textContent = winner === P1 ? '🔴' : '🟡';
    resTitle.textContent = winner === localPlayer ? '¡Ganaste! 🎉' : 'Perdiste 😢';
    resMsg.textContent   = `Jugador ${winner} se quedó con el tablero`;
  }

  /* ─── Registro ─────────────────────────────────────── */
  CX.registerGame({
    id: 'damas',
    screenId: 'damas-screen',
    start, onData, stop,
  });
})();
