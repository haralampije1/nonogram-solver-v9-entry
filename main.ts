// Nonogram Solver v9 - Optimized adaptive strategy using kit's search
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPuzzle, gridText, solveAll } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(I).sort();
const puzzles = [];

for (const id of ids) {
  const text = readFileSync(join(I, id, 'puzzle.txt'), 'utf8');
  puzzles.push(readPuzzle(text));
}

// Solve all with global work budget
const { results } = solveAll(puzzles, 800000);

for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const { grid } = results[i];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzles[i], grid));
}