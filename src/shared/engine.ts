import type {
  Cell,
  Dir,
  Orientation,
  Orientations,
  Segment,
  SimulationResult,
  StagePuzzle,
  TargetState,
} from './types.ts';

export const DR = [-1, 0, 1, 0] as const;
export const DC = [0, 1, 0, -1] as const;

const SLASH = [1, 0, 3, 2] as const;
const BACKSLASH = [3, 2, 1, 0] as const;

export const reflect = (orientation: Orientation, dir: Dir): Dir =>
  orientation === 0 ? SLASH[dir] : BACKSLASH[dir];

export const cellKey = (r: number, c: number): string => `${r},${c}`;

export const popcount = (n: number): number => {
  let count = 0;
  let v = n;
  while (v > 0) {
    count += v & 1;
    v >>= 1;
  }
  return count;
};

export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const hashString = (input: string): number => {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
};

type Beam = { r: number; c: number; dir: Dir; color: number };

/**
 * Traces every emitter beam through the board. Beams pass THROUGH targets
 * (so targets can be chained or crossed to mix colors), bounce off mirrors,
 * split at splitters and jump between paired portals. A visited set keyed by
 * (cell, direction, color) guarantees termination even with loops.
 */
export const simulateBoard = (
  puzzle: Pick<StagePuzzle, 'size' | 'cells'>,
  orientations: Orientations
): SimulationResult => {
  const { size, cells } = puzzle;
  const cellColors: number[] = new Array<number>(size * size).fill(0);
  const segments: Segment[] = [];
  const visited = new Set<number>();
  const queue: Beam[] = [];
  const portals: number[] = [];

  cells.forEach((cell, i) => {
    const r = Math.floor(i / size);
    const c = i % size;
    if (cell.kind === 'emitter') {
      queue.push({ r, c, dir: cell.dir, color: cell.color });
    } else if (cell.kind === 'portal') {
      portals.push(i);
    }
  });

  for (let head = 0; head < queue.length; head++) {
    const beam = queue[head];
    if (!beam) continue;
    const { r, c, dir, color } = beam;
    const key = ((r * size + c) * 4 + dir) * 8 + color;
    if (visited.has(key)) continue;
    visited.add(key);

    const nr = r + DR[dir];
    const nc = c + DC[dir];
    if (nr < 0 || nc < 0 || nr >= size || nc >= size) {
      segments.push({ fromR: r, fromC: c, toR: nr, toC: nc, color, kind: 'exit' });
      continue;
    }
    const ni = nr * size + nc;
    const cell: Cell | undefined = cells[ni];
    if (!cell) continue;
    if (cell.kind === 'wall' || cell.kind === 'emitter') {
      segments.push({ fromR: r, fromC: c, toR: nr, toC: nc, color, kind: 'stop' });
      continue;
    }

    cellColors[ni] = (cellColors[ni] ?? 0) | color;
    segments.push({ fromR: r, fromC: c, toR: nr, toC: nc, color, kind: 'beam' });

    if (cell.kind === 'mirror') {
      const o = orientations[cellKey(nr, nc)] ?? 0;
      queue.push({ r: nr, c: nc, dir: reflect(o, dir), color });
    } else if (cell.kind === 'splitter') {
      const o = orientations[cellKey(nr, nc)] ?? 0;
      queue.push({ r: nr, c: nc, dir, color });
      queue.push({ r: nr, c: nc, dir: reflect(o, dir), color });
    } else if (cell.kind === 'portal') {
      const other = portals.find((p) => p !== ni);
      if (other === undefined) {
        queue.push({ r: nr, c: nc, dir, color });
      } else {
        const or = Math.floor(other / size);
        const oc = other % size;
        cellColors[other] = (cellColors[other] ?? 0) | color;
        segments.push({ fromR: nr, fromC: nc, toR: or, toC: oc, color, kind: 'jump' });
        queue.push({ r: or, c: oc, dir, color });
      }
    } else {
      queue.push({ r: nr, c: nc, dir, color });
    }
  }

  const targets: TargetState[] = [];
  cells.forEach((cell, i) => {
    if (cell.kind !== 'target') return;
    const received = cellColors[i] ?? 0;
    targets.push({
      r: Math.floor(i / size),
      c: i % size,
      required: cell.color,
      received,
      lit: received === cell.color,
    });
  });
  const litCount = targets.filter((t) => t.lit).length;
  return {
    segments,
    cellColors,
    targets,
    litCount,
    solved: targets.length > 0 && litCount === targets.length,
  };
};

export const rotatableKeys = (puzzle: Pick<StagePuzzle, 'size' | 'cells'>): string[] => {
  const keys: string[] = [];
  puzzle.cells.forEach((cell, i) => {
    if (cell.kind === 'mirror' || cell.kind === 'splitter') {
      keys.push(cellKey(Math.floor(i / puzzle.size), i % puzzle.size));
    }
  });
  return keys;
};

export const hamming = (a: Orientations, b: Orientations): number => {
  let d = 0;
  for (const key of Object.keys(a)) {
    if ((a[key] ?? 0) !== (b[key] ?? 0)) d++;
  }
  return d;
};

export type Analysis = {
  solutions: number;
  minMoves: number;
  best: Orientations | null;
};

/** Brute-forces every orientation combination to find the minimum moves to solve. */
export const analyzePuzzle = (
  puzzle: Pick<StagePuzzle, 'size' | 'cells' | 'initial'>
): Analysis => {
  const keys = rotatableKeys(puzzle);
  const n = keys.length;
  let best: Orientations | null = null;
  let minMoves = Number.POSITIVE_INFINITY;
  let solutions = 0;
  for (let mask = 0; mask < 1 << n; mask++) {
    const candidate: Orientations = {};
    keys.forEach((key, i) => {
      candidate[key] = (mask >> i) & 1 ? 1 : 0;
    });
    if (!simulateBoard(puzzle, candidate).solved) continue;
    solutions++;
    const dist = hamming(candidate, puzzle.initial);
    if (dist < minMoves) {
      minMoves = dist;
      best = candidate;
    }
  }
  return { solutions, minMoves, best };
};

/** Returns the key of a rotatable cell that differs from the stored solution. */
export const getHintCell = (
  puzzle: Pick<StagePuzzle, 'solution'>,
  current: Orientations
): string | null => {
  for (const key of Object.keys(puzzle.solution)) {
    if ((current[key] ?? 0) !== (puzzle.solution[key] ?? 0)) return key;
  }
  return null;
};

export const toggleOrientation = (o: Orientation): Orientation => (o === 0 ? 1 : 0);
