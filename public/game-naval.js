/* ═══════════════════════════════════════════════════════
   BATALLA NAVAL — módulo de juego (2 jugadores)
   Tablero 10×10 · flota de 5 barcos (5,4,3,3,2 = 17 casillas).

   A diferencia de Connect/Quoridor/Damas, este juego tiene
   INFORMACIÓN OCULTA: cada jugador coloca su flota en secreto y
   solo conoce su propio tablero. Por eso NO se replica un estado
   común; cada peer mantiene el suyo y se intercambian acciones:

     → { type:'ready' }                       terminé de colocar
     → { type:'fire', r, c }                  disparo a tu (r,c)
     → { type:'result', r, c, hit, sunk,      respuesta a un disparo
                        cells, lost }
     → { type:'restart' }                     revancha

   El servidor solo reenvía estos mensajes (contrato 'msg'/relay),
   igual que en los otros juegos.
   ═══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ─── Constantes ───────────────────────────────────── */
  const N  = 10;
  const P1 = 1, P2 = 2;
  const FLEET = [
    { name: 'Portaaviones', size: 5 },
    { name: 'Acorazado',    size: 4 },
    { name: 'Crucero',      size: 3 },
    { name: 'Submarino',    size: 3 },
    { name: 'Destructor',   size: 2 },
  ];
  const SHIP_TOTAL = FLEET.length;   // 5

  /* ─── Estado ───────────────────────────────────────── */
  let localPlayer = null;
  let phase       = 'placement';     // 'placement' | 'firing' | 'over'
  let myTurn      = false;
  let iReady      = false, oppReady = false;

  // Mi flota (secreta)
  let grid  = [];    // N×N: -1 agua, o índice de barco 0..4
  let shots = [];    // N×N: disparos RECIBIDOS en mi tablero (bool)
  let ships = [];    // [{ index, size, name, cells:[[r,c]], hits }]

  // Mis disparos sobre el rival
  let track = [];    // N×N: null desconocido | 'miss' | 'hit' | 'sunk'

  // Colocación
  let placingIndex = 0;
  let orient       = 'h';   // 'h' | 'v'

  // Conteos de barcos a flote
  let myShipsLeft  = SHIP_TOTAL;
  let oppShipsLeft = SHIP_TOTAL;

  // DOM construido una sola vez
  let built    = false;
  let ownCells = [];   // [r][c]
  let enemyCells = []; // [r][c]

  /* ─── DOM ──────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
  const screenEl   = $('naval-screen');
  const ownBoardEl = $('n-own-board');
  const enemyBoard = $('n-enemy-board');
  const placeInfo  = $('n-place-info');
  const rotateBtn  = $('n-rotate-btn');
  const randomBtn  = $('n-random-btn');
  const clearBtn   = $('n-clear-btn');
  const readyBtn   = $('n-ready-btn');
  const hintEl     = $('n-hint');
  const turnDiscEl = $('n-turn-disc');
  const turnTextEl = $('n-turn-text');
  const hudP1      = $('n-hud-p1');
  const hudP2      = $('n-hud-p2');
  const shipsP1El  = $('n-ships-p1');
  const shipsP2El  = $('n-ships-p2');
  const overlay    = $('n-result-overlay');
  const resIcon    = $('n-result-icon');
  const resTitle   = $('n-result-title');
  const resMsg     = $('n-result-msg');
  const restartBtn = $('n-restart-btn');

  rotateBtn.addEventListener('click', () => { orient = orient === 'h' ? 'v' : 'h'; updatePlaceInfo(); });
  randomBtn.addEventListener('click', () => { if (phase === 'placement' && !iReady) { randomPlace(); renderOwn(); updateControls(); } });
  clearBtn .addEventListener('click', () => { if (phase === 'placement' && !iReady) { clearPlacement(); renderOwn(); updateControls(); } });
  readyBtn .addEventListener('click', onReadyClick);
  restartBtn.addEventListener('click', () => { CX.net.send({ type: 'restart' }); resetState(); renderAll(); });

  /* ══════════════════════════════════════════════════════
     CONTRATO DEL MÓDULO
     ══════════════════════════════════════════════════════ */
  function start({ localPlayer: lp }) {
    localPlayer = lp;
    if (!built) buildBoards();
    resetState();
    renderAll();
  }

  function onData(data) {
    switch (data.type) {
      case 'ready':   oppReady = true; maybeStart(); break;
      case 'fire':    onIncomingFire(data.r, data.c); break;
      case 'result':  onFireResult(data.r, data.c, data); break;
      case 'restart': resetState(); renderAll(); break;
    }
  }

  function stop() {
    phase = 'over';
    localPlayer = null;
    overlay.classList.add('hidden');
  }

  /* ══════════════════════════════════════════════════════
     ESTADO / REINICIO
     ══════════════════════════════════════════════════════ */
  function emptyGrid(fill) {
    return Array.from({ length: N }, () => Array(N).fill(fill));
  }

  function resetState() {
    phase  = 'placement';
    myTurn = false;
    iReady = false; oppReady = false;
    grid   = emptyGrid(-1);
    shots  = emptyGrid(false);
    track  = emptyGrid(null);
    ships  = [];
    placingIndex = 0;
    orient = 'h';
    myShipsLeft = SHIP_TOTAL;
    oppShipsLeft = SHIP_TOTAL;
    overlay.classList.add('hidden');
  }

  /* ══════════════════════════════════════════════════════
     COLOCACIÓN DE BARCOS
     ══════════════════════════════════════════════════════ */
  const inBoard = (r, c) => r >= 0 && r < N && c >= 0 && c < N;

  // Casillas que ocuparía un barco con origen (r,c). null si se sale.
  function shipCellsAt(r, c, size, o) {
    const cells = [];
    for (let i = 0; i < size; i++) {
      const rr = o === 'v' ? r + i : r;
      const cc = o === 'h' ? c + i : c;
      if (!inBoard(rr, cc)) return null;
      cells.push([rr, cc]);
    }
    return cells;
  }

  // ¿Se puede colocar? Todas las casillas deben ser agua (sin solape).
  function canPlace(cells) {
    return cells.every(([r, c]) => grid[r][c] === -1);
  }

  function placeShip(index, cells) {
    ships[index] = { index, size: FLEET[index].size, name: FLEET[index].name, cells, hits: 0 };
    cells.forEach(([r, c]) => { grid[r][c] = index; });
  }

  function clearPlacement() {
    grid = emptyGrid(-1);
    ships = [];
    placingIndex = 0;
  }

  function randomPlace() {
    clearPlacement();
    for (let index = 0; index < SHIP_TOTAL; index++) {
      const size = FLEET[index].size;
      let placed = false, attempts = 0;
      while (!placed && attempts < 2000) {
        const o = Math.random() < 0.5 ? 'h' : 'v';
        const r = Math.floor(Math.random() * N);
        const c = Math.floor(Math.random() * N);
        const cells = shipCellsAt(r, c, size, o);
        if (cells && canPlace(cells)) { placeShip(index, cells); placed = true; }
        attempts++;
      }
    }
    placingIndex = SHIP_TOTAL;
  }

  const allPlaced = () => ships.filter(Boolean).length === SHIP_TOTAL;

  /* ══════════════════════════════════════════════════════
     CONSTRUCCIÓN DE TABLEROS (una sola vez)
     ══════════════════════════════════════════════════════ */
  function buildBoards() {
    ownCells = buildGrid(ownBoardEl);
    enemyCells = buildGrid(enemyBoard);
    ownBoardEl.addEventListener('click', onOwnClick);
    ownBoardEl.addEventListener('mouseover', onOwnHover);
    ownBoardEl.addEventListener('mouseleave', clearPreview);
    enemyBoard.addEventListener('click', onEnemyClick);
    built = true;
  }

  function buildGrid(container) {
    container.innerHTML = '';
    const cells = [];
    for (let r = 0; r < N; r++) {
      cells[r] = [];
      for (let c = 0; c < N; c++) {
        const cell = document.createElement('div');
        cell.className = 'n-cell';
        cell.dataset.r = r; cell.dataset.c = c;
        container.appendChild(cell);
        cells[r][c] = cell;
      }
    }
    return cells;
  }

  /* ══════════════════════════════════════════════════════
     INTERACCIÓN — COLOCACIÓN
     ══════════════════════════════════════════════════════ */
  function onOwnClick(e) {
    if (phase !== 'placement' || iReady) return;
    const cell = e.target.closest('.n-cell'); if (!cell) return;
    if (placingIndex >= SHIP_TOTAL) return;
    const r = +cell.dataset.r, c = +cell.dataset.c;
    const cells = shipCellsAt(r, c, FLEET[placingIndex].size, orient);
    if (cells && canPlace(cells)) {
      placeShip(placingIndex, cells);
      placingIndex++;
      clearPreview();
      renderOwn();
      updateControls();
    }
  }

  function onOwnHover(e) {
    if (phase !== 'placement' || iReady || placingIndex >= SHIP_TOTAL) return;
    const cell = e.target.closest('.n-cell'); if (!cell) return;
    const r = +cell.dataset.r, c = +cell.dataset.c;
    const cells = shipCellsAt(r, c, FLEET[placingIndex].size, orient);
    clearPreview();
    if (!cells) {
      // marca al menos la casilla como inválida
      ownCells[r][c].classList.add('preview-bad');
      return;
    }
    const ok = canPlace(cells);
    cells.forEach(([rr, cc]) => ownCells[rr][cc].classList.add(ok ? 'preview-ok' : 'preview-bad'));
  }

  function clearPreview() {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++)
      ownCells[r][c].classList.remove('preview-ok', 'preview-bad');
  }

  function onReadyClick() {
    if (phase !== 'placement' || iReady || !allPlaced()) return;
    iReady = true;
    CX.net.send({ type: 'ready' });
    updateControls();
    hintEl.textContent = oppReady ? '¡A disparar!' : 'Esperando a que el rival coloque su flota…';
    maybeStart();
  }

  /* ══════════════════════════════════════════════════════
     ARRANQUE DE LA FASE DE DISPAROS
     ══════════════════════════════════════════════════════ */
  function maybeStart() {
    if (phase === 'placement' && iReady && oppReady) startFiring();
  }

  function startFiring() {
    phase  = 'firing';
    myTurn = (localPlayer === P1);   // el host dispara primero
    renderAll();
  }

  /* ══════════════════════════════════════════════════════
     INTERACCIÓN — DISPAROS
     ══════════════════════════════════════════════════════ */
  function onEnemyClick(e) {
    if (phase !== 'firing' || !myTurn) return;
    const cell = e.target.closest('.n-cell'); if (!cell) return;
    const r = +cell.dataset.r, c = +cell.dataset.c;
    if (track[r][c] !== null) return;      // ya disparado ahí

    myTurn = false;                        // se consume el turno; esperar resultado
    CX.net.send({ type: 'fire', r, c });
    renderAll();
  }

  // Soy el defensor: resuelvo un disparo entrante y respondo.
  function onIncomingFire(r, c) {
    if (phase !== 'firing') return;
    if (!inBoard(r, c) || shots[r][c]) return;
    shots[r][c] = true;

    const idx = grid[r][c];
    let hit = false, sunk = false, cells = null, lost = false;
    if (idx >= 0) {
      hit = true;
      const ship = ships[idx];
      ship.hits++;
      if (ship.hits >= ship.size) {
        sunk = true;
        cells = ship.cells;
        myShipsLeft--;
        if (myShipsLeft <= 0) lost = true;
      }
    }

    CX.net.send({ type: 'result', r, c, hit, sunk, cells, lost });

    if (lost) {
      phase = 'over';
      renderAll();
      setTimeout(() => showResult(false), 300);   // perdí
      return;
    }
    myTurn = true;                                  // ahora disparo yo
    renderAll();
  }

  // Soy el atacante: recibo el resultado de mi disparo.
  function onFireResult(r, c, res) {
    if (phase !== 'firing') return;
    if (res.sunk && Array.isArray(res.cells)) {
      res.cells.forEach(([rr, cc]) => { track[rr][cc] = 'sunk'; });
      oppShipsLeft--;
    } else {
      track[r][c] = res.hit ? 'hit' : 'miss';
    }

    if (res.lost) {
      phase = 'over';
      renderAll();
      setTimeout(() => showResult(true), 300);      // gané
      return;
    }
    renderAll();                                    // sigue siendo turno del rival
  }

  /* ══════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════ */
  function renderAll() {
    setPhaseClass();
    renderOwn();
    renderEnemy();
    updateControls();
    updateHUD();
  }

  function setPhaseClass() {
    screenEl.classList.remove('phase-placement', 'phase-firing', 'phase-over');
    screenEl.classList.add('phase-' + phase);
  }

  const isSunk = idx => ships[idx] && ships[idx].hits >= ships[idx].size;

  function renderOwn() {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const cell = ownCells[r][c];
      cell.className = 'n-cell';
      const idx = grid[r][c];
      if (idx >= 0) { cell.classList.add('ship'); if (isSunk(idx)) cell.classList.add('sunk'); }
      if (shots[r][c]) cell.classList.add(idx >= 0 ? 'hit' : 'miss');
    }
  }

  function renderEnemy() {
    const canFire = phase === 'firing' && myTurn;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const cell = enemyCells[r][c];
      cell.className = 'n-cell';
      const t = track[r][c];
      if (t === 'miss') cell.classList.add('miss');
      else if (t === 'hit') cell.classList.add('hit');
      else if (t === 'sunk') cell.classList.add('hit', 'sunk');
      else if (canFire) cell.classList.add('aim');
    }
    enemyBoard.classList.toggle('disabled', !canFire);
  }

  function updatePlaceInfo() {
    if (placingIndex < SHIP_TOTAL) {
      const s = FLEET[placingIndex];
      placeInfo.textContent = `Coloca: ${s.name} (${s.size}) · ${orient === 'h' ? 'horizontal' : 'vertical'}`;
    } else {
      placeInfo.textContent = 'Flota completa · pulsa Listo';
    }
  }

  function updateControls() {
    updatePlaceInfo();
    const placing = phase === 'placement' && !iReady;
    rotateBtn.disabled = !placing || placingIndex >= SHIP_TOTAL;
    randomBtn.disabled = !placing;
    clearBtn.disabled  = !placing || ships.filter(Boolean).length === 0;
    readyBtn.disabled  = !placing || !allPlaced();
  }

  function updateHUD() {
    const myEl  = localPlayer === P1 ? shipsP1El : shipsP2El;
    const oppEl = localPlayer === P1 ? shipsP2El : shipsP1El;
    myEl.textContent  = myShipsLeft;
    oppEl.textContent = oppShipsLeft;

    hudP1.classList.remove('active-turn');
    hudP2.classList.remove('active-turn');

    if (phase === 'placement') {
      turnDiscEl.style.background = 'var(--text-muted)';
      turnDiscEl.style.boxShadow  = 'none';
      turnTextEl.textContent = 'Coloca tu flota';
      return;
    }
    if (phase === 'over') {
      turnTextEl.textContent = 'Fin de la partida';
      return;
    }

    // firing
    const acting = myTurn ? localPlayer : (localPlayer === P1 ? P2 : P1);
    if (acting === P1) {
      turnDiscEl.style.background = 'var(--p1)';
      turnDiscEl.style.boxShadow  = '0 0 10px var(--p1-glow)';
      hudP1.classList.add('active-turn');
    } else {
      turnDiscEl.style.background = 'var(--p2)';
      turnDiscEl.style.boxShadow  = '0 0 10px var(--p2-glow)';
      hudP2.classList.add('active-turn');
    }
    turnTextEl.textContent = myTurn ? 'Tu turno — dispara' : 'Turno del rival…';
    if (phase === 'firing') {
      hintEl.textContent = myTurn
        ? 'Haz clic en el tablero de la derecha para disparar.'
        : 'Espera el disparo del rival.';
    }
  }

  /* ══════════════════════════════════════════════════════
     RESULTADO
     ══════════════════════════════════════════════════════ */
  function showResult(iWon) {
    overlay.classList.remove('hidden');
    resIcon.className   = 'result-icon ' + (iWon ? (localPlayer === P1 ? 'p1' : 'p2') : 'draw');
    resIcon.textContent = iWon ? '🚢' : '💥';
    resTitle.textContent = iWon ? '¡Ganaste! 🎉' : 'Perdiste 😢';
    resMsg.textContent   = iWon ? 'Hundiste toda la flota enemiga' : 'Tu flota fue hundida';
  }

  /* ─── Registro ─────────────────────────────────────── */
  CX.registerGame({
    id: 'naval',
    screenId: 'naval-screen',
    start, onData, stop,
  });
})();
