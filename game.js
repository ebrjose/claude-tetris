'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#7986cb', // J - indigo
  '#ffb74d', // L - orange
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');

const recordsTablePanel = document.getElementById('records-table-panel').querySelector('tbody');
const recordsTableOverlay = document.getElementById('records-table-overlay').querySelector('tbody');
const bestComboPanel = document.getElementById('best-combo-panel');
const maxLinesPanel = document.getElementById('max-lines-panel');
const bestComboOverlay = document.getElementById('best-combo-overlay');
const maxLinesOverlay = document.getElementById('max-lines-overlay');
const resetRecordsBtn = document.getElementById('reset-records-btn');
const overlayNameRow = document.getElementById('overlay-name-row');
const nameInput = document.getElementById('name-input');
const saveScoreBtn = document.getElementById('save-score-btn');

const RECORDS_KEY = 'tetris.records';
const BEST_COMBO_KEY = 'tetris.bestCombo';
const MAX_LINES_KEY = 'tetris.maxLines';
const MAX_RECORDS = 5;

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;
// per-game tracking
let combo, comboBest, maxLinesGame;
// row index that should be highlighted in the records tables (-1 = none)
let highlightIndex = -1;

function loadRecords() {
  try {
    const data = JSON.parse(localStorage.getItem(RECORDS_KEY));
    if (Array.isArray(data)) return data;
  } catch (e) { /* ignore corrupt data */ }
  return [];
}

function loadNumber(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (typeof v === 'number' && isFinite(v)) return v;
  } catch (e) { /* ignore corrupt data */ }
  return 0;
}

function saveRecords(records) {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch (e) { /* storage may be unavailable */ }
}

function saveNumber(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* storage may be unavailable */ }
}

// Returns the index where `score` would land in the top-5 (descending),
// or -1 if it does not qualify.
function qualifyingIndex(records, value) {
  if (value <= 0) return -1;
  for (let i = 0; i < records.length; i++) {
    if (value > records[i].score) return i;
  }
  return records.length < MAX_RECORDS ? records.length : -1;
}

function renderRecordsInto(tbody, records, highlight) {
  tbody.innerHTML = '';
  if (records.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.className = 'records-empty';
    td.textContent = 'Sin récords';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  records.forEach((rec, i) => {
    const tr = document.createElement('tr');
    if (i === highlight) tr.className = 'highlight';
    const rank = document.createElement('td');
    rank.className = 'rec-rank';
    rank.textContent = (i + 1) + '.';
    const name = document.createElement('td');
    name.className = 'rec-name';
    name.textContent = rec.name || '---';
    const sc = document.createElement('td');
    sc.className = 'rec-score';
    sc.textContent = Number(rec.score).toLocaleString();
    tr.appendChild(rank);
    tr.appendChild(name);
    tr.appendChild(sc);
    tbody.appendChild(tr);
  });
}

function renderRecords() {
  const records = loadRecords();
  const bestCombo = loadNumber(BEST_COMBO_KEY);
  const maxLines = loadNumber(MAX_LINES_KEY);
  // In the side panel, highlight a row only if it is the saved entry.
  renderRecordsInto(recordsTablePanel, records, highlightIndex);
  renderRecordsInto(recordsTableOverlay, records, highlightIndex);
  bestComboPanel.textContent = bestCombo;
  maxLinesPanel.textContent = maxLines;
  bestComboOverlay.textContent = bestCombo;
  maxLinesOverlay.textContent = maxLines;
}

function saveScoreEntry(name) {
  const records = loadRecords();
  const idx = qualifyingIndex(records, score);
  if (idx === -1) return;
  const clean = (name || '').trim().slice(0, 12) || 'Anónimo';
  records.splice(idx, 0, { name: clean, score });
  records.sort((a, b) => b.score - a.score);
  if (records.length > MAX_RECORDS) records.length = MAX_RECORDS;
  saveRecords(records);
  highlightIndex = records.findIndex(r => r.name === clean && r.score === score);
  renderRecords();
}

function resetRecords() {
  try {
    localStorage.removeItem(RECORDS_KEY);
    localStorage.removeItem(BEST_COMBO_KEY);
    localStorage.removeItem(MAX_LINES_KEY);
  } catch (e) { /* storage may be unavailable */ }
  highlightIndex = -1;
  renderRecords();
}

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
    // combo: consecutive locks that each clear >= 1 line
    combo++;
    if (combo > comboBest) comboBest = combo;
    // max lines: most lines cleared in a single clearLines() call
    if (cleared > maxLinesGame) maxLinesGame = cleared;
  } else {
    combo = 0;
  }
  return cleared;
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = '#22222e';
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;

  // Persist best-ever combo and max-lines for this game.
  if (comboBest > loadNumber(BEST_COMBO_KEY)) saveNumber(BEST_COMBO_KEY, comboBest);
  if (maxLinesGame > loadNumber(MAX_LINES_KEY)) saveNumber(MAX_LINES_KEY, maxLinesGame);

  // Show the name input only when the score qualifies for the top 5.
  highlightIndex = -1;
  const records = loadRecords();
  if (qualifyingIndex(records, score) !== -1) {
    overlayNameRow.classList.remove('hidden');
    nameInput.value = '';
    nameInput.disabled = false;
    saveScoreBtn.disabled = false;
  } else {
    overlayNameRow.classList.add('hidden');
  }
  renderRecords();
  overlay.classList.remove('hidden');
  if (qualifyingIndex(records, score) !== -1) nameInput.focus();
}

function commitScore() {
  saveScoreEntry(nameInput.value);
  nameInput.disabled = true;
  saveScoreBtn.disabled = true;
  overlayNameRow.classList.add('hidden');
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlayNameRow.classList.add('hidden');
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  dropInterval = 1000;
  dropAccum = 0;
  combo = 0;
  comboBest = 0;
  maxLinesGame = 0;
  highlightIndex = -1;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  renderRecords();
  overlayNameRow.classList.add('hidden');
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);
resetRecordsBtn.addEventListener('click', resetRecords);
saveScoreBtn.addEventListener('click', commitScore);
nameInput.addEventListener('keydown', e => {
  if (e.code === 'Enter') { e.preventDefault(); commitScore(); }
  e.stopPropagation();
});

init();
