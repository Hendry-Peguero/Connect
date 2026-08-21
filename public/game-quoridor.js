/* ═══════════════════════════════════════════════════════
   QUORIDOR — módulo de juego (2 jugadores)
   Tablero 9×9 · 10 muros por jugador.

   Coordenadas de celda: (r, c) con r,c ∈ 0..8.
   Muros por su esquina superior-izquierda, r,c ∈ 0..7:
     H(r,c) = muro horizontal, groove bajo la fila r,
              cubre columnas c y c+1  → bloquea movimiento vertical.
     V(r,c) = muro vertical, groove a la derecha de la col c,
              cubre filas r y r+1     → bloquea movimiento horizontal.

   Ambos peers ejecutan la MISMA lógica determinista; sólo se
   transmite la acción ('move' / 'wall' / 'restart').
   ═══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ─── Constantes ───────────────────────────────────── */
  const N = 9;              // tablero 9×9
  const WALLS_START = 10;   // muros por jugador
  const P1 = 1, P2 = 2;
  const GOAL_ROW = { [P1]: 0, [P2]: N - 1 };   // P1 sube, P2 baja
  const START    = { [P1]: [N - 1, 4], [P2]: [0, 4] };

  /* ─── Estado ───────────────────────────────────────── */
  let pawns       = {};     // { P1:[r,c], P2:[r,c] }
  let wallsH      = new Set();
  let wallsV      = new Set();
  let wallsLeft   = {};     // { P1:n, P2:n }
  let currentTurn = P1;
  let localPlayer = null;
  let gameActive  = false;

  let cellEls = [];         // [r][c]
  let hSegEls = [];         // [r 0..7][c 0..8]
  let vSegEls = [];         // [r 0..8][c 0..7]
  let postEls = [];         // [r 0..7][c 0..7]
  let previewed = [];       // elementos con preview activo
  let built = false;

  /* ─── DOM ──────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
  const boardEl    = $('q-board');
  const turnDiscEl = $('q-turn-disc');
  const turnTextEl = $('q-turn-text');
  const hudP1      = $('q-hud-p1');
  const hudP2      = $('q-hud-p2');
  const wallsP1El  = $('q-walls-p1');
  const wallsP2El  = $('q-walls-p2');
  const overlay    = $('q-result-overlay');
  const resIcon    = $('q-result-icon');
  const resTitle   = $('q-result-title');
  const resMsg     = $('q-result-msg');
  const restartBtn = $('q-restart-btn');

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
      case 'move':    applyMove(data.r, data.c, false); break;
      case 'wall':    applyWall(data.o, data.r, data.c, false); break;
      case 'restart': resetGame(); break;
    }
  }

  function stop() {
    gameActive  = false;
    localPlayer = null;
    overlay.classList.add('hidden');
  }

  /* ══════════════════════════════════════════════════════
     CONSTRUCCIÓN DEL TABLERO (una sola vez)
     ══════════════════════════════════════════════════════ */
  function buildBoard() {
    boardEl.innerHTML = '';
    cellEls = []; hSegEls = []; vSegEls = []; postEls = [];

    // Celdas (r,c) → grid (2r+1, 2c+1)
    for (let r = 0; r < N; r++) {
      cellEls[r] = [];
      for (let c = 0; c < N; c++) {
        const cell = document.createElement('div');
        cell.className = 'q-cell';
        cell.style.gridRow    = 2 * r + 1;
        cell.style.gridColumn = 2 * c + 1;
        cell.dataset.r = r; cell.dataset.c = c;
        boardEl.appendChild(cell);
        cellEls[r][c] = cell;
      }
    }

    // Surcos horizontales hSeg(r,c): r 0..7 (groove), c 0..8 (celda) → grid (2r+2, 2c+1)
    for (let r = 0; r < N - 1; r++) {
      hSegEls[r] = [];
      for (let c = 0; c < N; c++) {
        const seg = document.createElement('div');
        seg.className = 'q-slot q-slot--h';
        seg.style.gridRow    = 2 * r + 2;
        seg.style.gridColumn = 2 * c + 1;
        seg.dataset.o = 'H'; seg.dataset.r = r; seg.dataset.c = c;
        boardEl.appendChild(seg);
        hSegEls[r][c] = seg;
      }
    }

    // Surcos verticales vSeg(r,c): r 0..8 (celda), c 0..7 (groove) → grid (2r+1, 2c+2)
    for (let r = 0; r < N; r++) {
      vSegEls[r] = [];
      for (let c = 0; c < N - 1; c++) {
        const seg = document.createElement('div');
        seg.className = 'q-slot q-slot--v';
        seg.style.gridRow    = 2 * r + 1;
        seg.style.gridColumn = 2 * c + 2;
        seg.dataset.o = 'V'; seg.dataset.r = r; seg.dataset.c = c;
        boardEl.appendChild(seg);
        vSegEls[r][c] = seg;
      }
    }

    // Postes (cruces) post(r,c): r,c 0..7 → grid (2r+2, 2c+2)
    for (let r = 0; r < N - 1; r++) {
      postEls[r] = [];
      for (let c = 0; c < N - 1; c++) {
        const post = document.createElement('div');
        post.className = 'q-post';
        post.style.gridRow    = 2 * r + 2;
        post.style.gridColumn = 2 * c + 2;
        boardEl.appendChild(post);
        postEls[r][c] = post;
      }
    }

    // Delegación de eventos
    boardEl.addEventListener('click', onBoardClick);
    boardEl.addEventListener('mouseover', onBoardMouseOver);
    boardEl.addEventListener('mouseout', clearPreview);
    built = true;
  }

  /* ══════════════════════════════════════════════════════
     REINICIO / RENDER
     ══════════════════════════════════════════════════════ */
  function resetGame() {
    pawns     = { [P1]: [...START[P1]], [P2]: [...START[P2]] };
    wallsH    = new Set();
    wallsV    = new Set();
    wallsLeft = { [P1]: WALLS_START, [P2]: WALLS_START };
    currentTurn = P1;
    gameActive  = true;
    overlay.classList.add('hidden');
    refresh();
  }

  function refresh() {
    clearPreview();

    // Peones + movimientos legales
    const legal = (gameActive && currentTurn === localPlayer)
      ? getLegalMoves(currentTurn) : [];
    const legalSet = new Set(legal.map(([r, c]) => r + ',' + c));

    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const cell = cellEls[r][c];
        cell.classList.remove('p1', 'p2', 'legal');
        if (pawns[P1][0] === r && pawns[P1][1] === c) cell.classList.add('p1');
        if (pawns[P2][0] === r && pawns[P2][1] === c) cell.classList.add('p2');
        if (legalSet.has(r + ',' + c)) cell.classList.add('legal');
      }
    }

    // Muros colocados
    for (let r = 0; r < N - 1; r++)
      for (let c = 0; c < N; c++) hSegEls[r][c].classList.remove('filled');
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N - 1; c++) vSegEls[r][c].classList.remove('filled');
    for (let r = 0; r < N - 1; r++)
      for (let c = 0; c < N - 1; c++) postEls[r][c].classList.remove('filled');

    wallsH.forEach(k => {
      const [r, c] = k.split(',').map(Number);
      hSegEls[r][c].classList.add('filled');
      hSegEls[r][c + 1].classList.add('filled');
      postEls[r][c].classList.add('filled');
    });
    wallsV.forEach(k => {
      const [r, c] = k.split(',').map(Number);
      vSegEls[r][c].classList.add('filled');
      vSegEls[r + 1][c].classList.add('filled');
      postEls[r][c].classList.add('filled');
    });

    // Colocación de muros activa sólo en tu turno y con muros disponibles
    const canWall = gameActive && currentTurn === localPlayer && wallsLeft[localPlayer] > 0;
    boardEl.classList.toggle('walls-off', !canWall);

    updateHUD();
  }

  function updateHUD() {
    wallsP1El.textContent = wallsLeft[P1];
    wallsP2El.textContent = wallsLeft[P2];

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
     MUROS: consultas de bloqueo
     ══════════════════════════════════════════════════════ */
  const inRange = (r, c, max) => r >= 0 && r < max && c >= 0 && c < max;
  const hasV = (r, c) => inRange(r, c, N - 1) && wallsV.has(r + ',' + c);
  const hasH = (r, c) => inRange(r, c, N - 1) && wallsH.has(r + ',' + c);

  // ¿Hay muro entre celdas adyacentes (r,c) y (nr,nc)?
  function blocked(r, c, nr, nc) {
    const dr = nr - r, dc = nc - c;
    if (dc === 1)  return hasV(r, c)     || hasV(r - 1, c);       // derecha
    if (dc === -1) return hasV(r, c - 1) || hasV(r - 1, c - 1);   // izquierda
    if (dr === 1)  return hasH(r, c)     || hasH(r, c - 1);       // abajo
    if (dr === -1) return hasH(r - 1, c) || hasH(r - 1, c - 1);   // arriba
    return true;
  }

  const inBoard = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

  /* ══════════════════════════════════════════════════════
     MOVIMIENTOS LEGALES DEL PEÓN (con salto / diagonal)
     ══════════════════════════════════════════════════════ */
  const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function getLegalMoves(player) {
    const [pr, pc] = pawns[player];
    const opp = pawns[player === P1 ? P2 : P1];
    const moves = [];

    for (const [dr, dc] of DIRS) {
      const nr = pr + dr, nc = pc + dc;
      if (!inBoard(nr, nc) || blocked(pr, pc, nr, nc)) continue;

      if (nr !== opp[0] || nc !== opp[1]) {
        moves.push([nr, nc]);                       // casilla libre
        continue;
      }

      // Casilla ocupada por el rival → salto recto
      const br = nr + dr, bc = nc + dc;
      if (inBoard(br, bc) && !blocked(nr, nc, br, bc)) {
        moves.push([br, bc]);
      } else {
        // Salto bloqueado → diagonales perpendiculares
        const perps = dr === 0 ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
        for (const [pdr, pdc] of perps) {
          const dr2 = nr + pdr, dc2 = nc + pdc;
          if (inBoard(dr2, dc2) && !blocked(nr, nc, dr2, dc2)) moves.push([dr2, dc2]);
        }
      }
    }
    return moves;
  }

  /* ══════════════════════════════════════════════════════
     VALIDACIÓN DE MUROS (solape + BFS de camino)
     ══════════════════════════════════════════════════════ */
  function canPlaceWall(o, r, c) {
    if (!inRange(r, c, N - 1)) return false;

    if (o === 'H') {
      if (hasH(r, c) || hasH(r, c - 1) || hasH(r, c + 1)) return false;  // solape
      if (hasV(r, c)) return false;                                      // cruce
    } else {
      if (hasV(r, c) || hasV(r - 1, c) || hasV(r + 1, c)) return false;
      if (hasH(r, c)) return false;
    }

    // Añadir tentativamente y comprobar que ambos jugadores llegan a su meta
    const set = o === 'H' ? wallsH : wallsV;
    const key = r + ',' + c;
    set.add(key);
    const ok = hasPath(P1) && hasPath(P2);
    set.delete(key);
    return ok;
  }

  // BFS ignorando peones: ¿el jugador puede alcanzar su fila meta?
  function hasPath(player) {
    const goal = GOAL_ROW[player];
    const [sr, sc] = pawns[player];
    const seen = new Set([sr + ',' + sc]);
    const queue = [[sr, sc]];

    while (queue.length) {
      const [r, c] = queue.shift();
      if (r === goal) return true;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr, nc = c + dc;
        const k = nr + ',' + nc;
        if (inBoard(nr, nc) && !seen.has(k) && !blocked(r, c, nr, nc)) {
          seen.add(k);
          queue.push([nr, nc]);
        }
      }
    }
    return false;
  }

  /* ══════════════════════════════════════════════════════
     APLICAR ACCIONES
     ══════════════════════════════════════════════════════ */
  function applyMove(r, c, isLocal) {
    if (!gameActive) return;
    pawns[currentTurn] = [r, c];
    if (isLocal) CX.net.send({ type: 'move', r, c });

    if (r === GOAL_ROW[currentTurn]) {
      gameActive = false;
      refresh();
      setTimeout(() => showResult(currentTurn), 250);
      return;
    }
    currentTurn = currentTurn === P1 ? P2 : P1;
    refresh();
  }

  function applyWall(o, r, c, isLocal) {
    if (!gameActive) return;
    (o === 'H' ? wallsH : wallsV).add(r + ',' + c);
    wallsLeft[currentTurn]--;
    if (isLocal) CX.net.send({ type: 'wall', o, r, c });
    currentTurn = currentTurn === P1 ? P2 : P1;
    refresh();
  }

  /* ══════════════════════════════════════════════════════
     INTERACCIÓN
     ══════════════════════════════════════════════════════ */
  function myTurn() {
    return gameActive && localPlayer !== null && currentTurn === localPlayer;
  }

  // Dado un surco, deducir el muro candidato (con clamp en los bordes)
  function wallFromSlot(el) {
    const o = el.dataset.o;
    let r = +el.dataset.r, c = +el.dataset.c;
    if (o === 'H') c = Math.min(c, N - 2);         // c ∈ 0..7
    else           r = Math.min(r, N - 2);         // r ∈ 0..7
    return { o, r, c };
  }

  function onBoardClick(e) {
    if (!myTurn()) return;

    const cell = e.target.closest('.q-cell');
    if (cell && cell.classList.contains('legal')) {
      applyMove(+cell.dataset.r, +cell.dataset.c, true);
      return;
    }

    const slot = e.target.closest('.q-slot');
    if (slot && wallsLeft[localPlayer] > 0) {
      const { o, r, c } = wallFromSlot(slot);
      if (canPlaceWall(o, r, c)) applyWall(o, r, c, true);
    }
  }

  function onBoardMouseOver(e) {
    const slot = e.target.closest('.q-slot');
    if (!slot) return;
    if (!myTurn() || wallsLeft[localPlayer] <= 0) return;

    const { o, r, c } = wallFromSlot(slot);
    const ok = canPlaceWall(o, r, c);
    const cls = ok ? 'preview' : 'preview-bad';

    if (o === 'H') {
      addPreview(hSegEls[r][c], cls);
      addPreview(hSegEls[r][c + 1], cls);
      addPreview(postEls[r][c], cls);
    } else {
      addPreview(vSegEls[r][c], cls);
      addPreview(vSegEls[r + 1][c], cls);
      addPreview(postEls[r][c], cls);
    }
  }

  function addPreview(el, cls) { el.classList.add(cls); previewed.push(el); }

  function clearPreview() {
    previewed.forEach(el => el.classList.remove('preview', 'preview-bad'));
    previewed = [];
  }

  /* ══════════════════════════════════════════════════════
     RESULTADO
     ══════════════════════════════════════════════════════ */
  function showResult(winner) {
    overlay.classList.remove('hidden');
    resIcon.className   = `result-icon ${winner === P1 ? 'p1' : 'p2'}`;
    resIcon.textContent = winner === P1 ? '🔴' : '🟡';
    resTitle.textContent = winner === localPlayer ? '¡Ganaste! 🎉' : 'Perdiste 😢';
    resMsg.textContent   = `Jugador ${winner} llegó a la meta`;
  }

  /* ─── Registro ─────────────────────────────────────── */
  CX.registerGame({
    id: 'quoridor',
    screenId: 'quoridor-screen',
    start, onData, stop,
  });
})();
