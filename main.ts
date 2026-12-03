// Nonogram solver v13 - No search, just line solving + probing + massive smart guessing
// For large puzzles, search is too slow; guessing with constraint propagation is faster

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solveLine, lineSolve, probe, makePuzzle, verify, UNKNOWN, FILLED, EMPTY } from './nonogram.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const UNKNOWN_VAL = 0;
const FILLED_VAL = 1;
const EMPTY_VAL = 2;

function readPuzzle(text: string) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l: string) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return { width, height, rows: lines.slice(1, 1 + height).map(clue), cols: lines.slice(1 + height, 1 + height + width).map(clue) };
}

function gridText(puzzle: ReturnType<typeof readPuzzle>, grid: Int8Array) {
  const { width, height } = puzzle;
  const rows = [];
  for (let y = 0; y < height; y++) {
    let line = '';
    for (let x = 0; x < width; x++) {
      line += grid[y * width + x] === FILLED_VAL ? '#' : '.';
    }
    rows.push(line);
  }
  return rows.join('\n') + '\n';
}

// Selective probing: only probe top N most constrained cells
function selectiveProbe(puzzle: ReturnType<typeof readPuzzle>, grid: Int8Array, maxCells: number, budget: number): { status: 'solved' | 'stuck' | 'contradiction'; work: number } {
  let work = 0;
  let r = lineSolve(puzzle, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };

  const { width: W, height: H } = puzzle;
  const rowUnknowns = new Int32Array(H);
  const colUnknowns = new Int32Array(W);
  const unknowns: number[] = [];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN_VAL) {
      rowUnknowns[y]++;
      colUnknowns[x]++;
      unknowns.push(y * W + x);
    }
  }

  unknowns.sort((a, b) => {
    const ay = (a / W) | 0, ax = a % W;
    const by = (b / W) | 0, bx = b % W;
    return (rowUnknowns[ay] + colUnknowns[ax]) - (rowUnknowns[by] + colUnknowns[bx]);
  });

  const cellsToProbe = Math.min(maxCells, unknowns.length);

  for (let moved = true; moved && work < budget; ) {
    moved = false;
    for (let i = 0; i < cellsToProbe; i++) {
      const cell = unknowns[i];
      if (grid[cell] !== UNKNOWN_VAL) continue;

      const a = trial(puzzle, grid, cell, FILLED_VAL, budget - work);
      work += a.work;
      if (a.status === 'solved') { grid.set(a.grid); return { status: 'solved', work }; }
      const b = trial(puzzle, grid, cell, EMPTY_VAL, budget - work);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return { status: 'solved', work }; }
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction', work };

      let changed = false;
      if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
      else {
        for (let j = 0; j < grid.length; j++) {
          if (grid[j] === UNKNOWN_VAL && a.grid[j] !== UNKNOWN_VAL && a.grid[j] === b.grid[j]) {
            grid[j] = a.grid[j];
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

// Fast search with lineSolve only (no probing at nodes)
function fastSearch(puzzle: ReturnType<typeof readPuzzle>, grid: Int8Array, budget: number): Int8Array | null {
  const solutions: Int8Array[] = [];
  let work = 0;
  let out = false;

  const settle = (g: Int8Array): 'solved' | 'stuck' | 'contradiction' => {
    const r = lineSolve(puzzle, g, budget - work);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };

  const branchCell = (g: Int8Array): number => {
    let best = -1, bestCount = Infinity;
    const { width: W, height: H } = puzzle;
    for (let y = 0; y < H; y++) {
      let n = 0, first = -1;
      for (let x = 0; x < W; x++) if (g[y * W + x] === UNKNOWN_VAL) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0, first = -1;
      for (let y = 0; y < H; y++) if (g[y * W + x] === UNKNOWN_VAL) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    return best;
  };

  const visit = (g: Int8Array) => {
    if (out || solutions.length >= 1) return;
    const status = settle(g);
    if (out || status === 'contradiction') return;
    if (status === 'solved') { solutions.push(g); return; }
    const cell = branchCell(g);
    if (cell < 0) return;
    for (const v of [FILLED_VAL, EMPTY_VAL]) {
      const ng = g.slice(); ng[cell] = v; visit(ng);
      if (out || solutions.length >= 1) return;
    }
  };

  visit(grid.slice());
  return solutions[0] || null;
}

function trial(puzzle: ReturnType<typeof readPuzzle>, grid: Int8Array, cell: number, value: number, budget: number) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

function solvePuzzle(puzzle: ReturnType<typeof readPuzzle>): Int8Array {
  const cellCount = puzzle.width * puzzle.height;
  const grid = new Int8Array(cellCount);

  // Phase 1: Line solving
  let r = lineSolve({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, grid, 100000);
  if (r.status !== 'stuck') return grid;

  // Phase 2: Use full probing for small/medium, selective for large
  if (cellCount < 4000) {
    // Full probing (kit's probe) for small/medium puzzles
    const probeBudget = cellCount < 2000 ? 300000 : 500000;
    r = probe({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, grid, probeBudget);
    if (r.status !== 'stuck') return grid;
  } else {
    // Selective probing for large puzzles
    const probeBudget = 300000;
    const maxProbeCells = 30;
    r = selectiveProbe({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, grid, maxProbeCells, probeBudget);
    if (r.status !== 'stuck') return grid;
  }

  // Phase 3: For small/medium puzzles, try fast search
  if (cellCount < 2500) {
    const searchBudget = 500000;
    const result = fastSearch({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, grid, searchBudget);
    if (result) return result;
  }
  // For large puzzles, NO SEARCH - go straight to massive constrained guessing
  // This is much faster than search for large puzzles

  // Get unknowns sorted by constraint
  const unknowns: number[] = [];
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN_VAL) unknowns.push(i);

  const { width: W, height: H } = puzzle;
  const rowUnknowns = new Int32Array(H);
  const colUnknowns = new Int32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN_VAL) rowUnknowns[y]++;
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN_VAL) colUnknowns[x]++;
  unknowns.sort((a, b) => {
    const ay = (a / W) | 0, ax = a % W;
    const by = (b / W) | 0, bx = b % W;
    return (rowUnknowns[ay] + colUnknowns[ax]) - (rowUnknowns[by] + colUnknowns[bx]);
  });

  // For large puzzles, do many more guesses
  const maxGuesses = cellCount > 3500 ? 200000 : cellCount > 2000 ? 80000 : 30000;

  for (let g = 0; g < Math.min(maxGuesses, unknowns.length); g++) {
    const cell = unknowns[g];
    if (grid[cell] !== UNKNOWN_VAL) continue;

    // Try FILLED first
    const trialGrid = grid.slice();
    trialGrid[cell] = FILLED_VAL;
    const r1 = lineSolve({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, trialGrid, 10000);
    if (r1.status === 'solved') return trialGrid;
    if (r1.status === 'contradiction') {
      grid[cell] = EMPTY_VAL;
      const r2 = lineSolve({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, grid, 10000);
      if (r2.status === 'solved') return grid;
      if (r2.status === 'contradiction') return grid;
      continue;
    }

    // Try EMPTY
    const trialGrid2 = grid.slice();
    trialGrid2[cell] = EMPTY_VAL;
    const r3 = lineSolve({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, trialGrid2, 10000);
    if (r3.status === 'solved') return trialGrid2;
    if (r3.status === 'contradiction') {
      grid[cell] = FILLED_VAL;
      const r4 = lineSolve({ ...puzzle, rows: puzzle.rows, cols: puzzle.cols }, grid, 10000);
      if (r4.status === 'solved') return grid;
      if (r4.status === 'contradiction') return grid;
      continue;
    }

    // Neither contradicted - pick the one that reduces unknowns more
    const unknowns1 = trialGrid.filter(c => c === UNKNOWN_VAL).length;
    const unknowns2 = trialGrid2.filter(c => c === UNKNOWN_VAL).length;
    if (unknowns1 <= unknowns2) grid.set(trialGrid);
    else grid.set(trialGrid2);
  }

  return grid;
}

for (const id of readdirSync(I).sort()) {
  const text = readFileSync(join(I, id, 'puzzle.txt'), 'utf8');
  const puzzle = readPuzzle(text);
  const grid = solvePuzzle(puzzle);
  console.log(`${id}: ${puzzle.width}x${puzzle.height} ${verify(puzzle, grid) ? 'SOLVED' : 'UNSOLVED'}`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}