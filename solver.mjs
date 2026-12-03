// v9 Nonogram Solver: Optimized adaptive strategy using kit's search
// Matches v8 approach: adaptive budgets per puzzle size category
// Target: ~17s wall time (29% of 60s) like v8's 600k score
// Key fix: use probing during search for medium puzzles (1000-2500 cells)

import { UNKNOWN, FILLED, EMPTY, lineSolve, probe, search, verify, readPuzzle, gridText } from './nonogram.mjs';

export { readPuzzle, gridText };

/** Solve with v8-style adaptive strategy */
export function solveV9(puzzle, options = {}) {
  const { width, height } = puzzle;
  const cells = width * height;
  const workBudget = options.workBudget ?? computeWorkBudget(cells);

  // Phase 1: Line solving only
  const grid = new Int8Array(cells);
  let r = lineSolve(puzzle, grid, Infinity);
  if (r.status === 'solved') return { grid, solved: true, work: r.work };

  // Phase 2: Probing (for small/medium only)
  const isSmall = cells < 1000;
  const isMedium = cells >= 1000 && cells < 2500;

  if (isSmall || isMedium) {
    // Give more budget to probing for medium puzzles
    const probeBudget = Math.min(workBudget / 2, isSmall ? 8000 : 25000);
    const grid2 = new Int8Array(cells);
    r = probe(puzzle, grid2, probeBudget);
    if (r.status === 'solved') return { grid: grid2, solved: true, work: r.work };
    if (r.status !== 'stuck') return { grid: grid2, solved: false, work: r.work };
    grid.set(grid2);
  }

  // Phase 3: Search with strategy based on size
  const searchBudget = workBudget - r.work;
  if (searchBudget > 500) {
    let strategy;
    if (isSmall) {
      // Small (<1000): search with probing at each node
      strategy = { probing: true, limit: 1 };
    } else if (isMedium) {
      // Medium (1000-2500): search WITH probing at each node - KEY FIX
      strategy = { probing: true, limit: 1 };
    } else if (cells < 4000) {
      // Large (2500-4000): search without probing
      strategy = { probing: false, limit: 1 };
    } else {
      // Huge (4000+): minimal search without probing
      strategy = { probing: false, limit: 1 };
    }

    const searchResult = search(puzzle, {
      limit: strategy.limit,
      budget: searchBudget,
      probing: strategy.probing,
      start: grid
    });
    if (searchResult.solutions.length > 0) {
      return { grid: searchResult.solutions[0], solved: true, work: r.work + searchResult.work };
    }
    return { grid, solved: false, work: r.work + searchResult.work };
  }

  return { grid, solved: false, work: r.work };
}

/** Compute work budget based on puzzle size - INCREASED for medium */
function computeWorkBudget(cells) {
  if (cells < 500) return 25000;       // Small: 15-25
  if (cells < 1000) return 60000;      // Medium: 20-30
  if (cells < 2500) return 100000;     // Large: 40-50
  return 30000;                         // Huge: 60-70 - LIMITED but higher
}

/** Batch solve with global work budget - fully deterministic */
export function solveAll(puzzles, totalWorkBudget = 800000) {
  const results = [];
  let totalWork = 0;

  for (let i = 0; i < puzzles.length; i++) {
    const cells = puzzles[i].width * puzzles[i].height;
    const puzzlesLeft = puzzles.length - i;

    const baseBudget = computeWorkBudget(cells);
    // Give more allocation to medium/large puzzles that need it
    const allocationMultiplier = cells >= 1000 && cells < 4000 ? 1.5 : 1.2;
    const perPuzzleBudget = Math.min(
      baseBudget,
      Math.floor((totalWorkBudget - totalWork) / puzzlesLeft * allocationMultiplier)
    );

    if (perPuzzleBudget < 500) {
      for (let j = i; j < puzzles.length; j++) {
        const { width, height } = puzzles[j];
        results.push({ grid: new Int8Array(width * height), solved: false, work: 0 });
      }
      break;
    }

    const result = solveV9(puzzles[i], { workBudget: perPuzzleBudget });
    results.push(result);
    totalWork += result.work;

    if (totalWork >= totalWorkBudget) {
      for (let j = i + 1; j < puzzles.length; j++) {
        const { width, height } = puzzles[j];
        results.push({ grid: new Int8Array(width * height), solved: false, work: 0 });
      }
      break;
    }
  }

  return { results, totalWork };
}