import {
  DC,
  DR,
  analyzePuzzle,
  cellKey,
  hashString,
  mulberry32,
  popcount,
  simulateBoard,
} from './engine.ts';
import type { RankTier } from './api.ts';
import type {
  Cell,
  DailyPack,
  Dir,
  Orientation,
  Orientations,
  StagePuzzle,
} from './types.ts';

const DAY_MS = 86_400_000;
/** Day #1 = hackathon start. */
const EPOCH_MS = Date.UTC(2026, 10, 11);

const dayKeyToMs = (dayKey: string): number => Date.parse(`${dayKey}T00:00:00Z`);

export const getUtcDayKey = (date: Date = new Date()): string =>
  date.toISOString().slice(0, 10);

export const isValidDayKey = (dayKey: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(dayKey) &&
  !Number.isNaN(dayKeyToMs(dayKey)) &&
  getUtcDayKey(new Date(dayKeyToMs(dayKey))) === dayKey;

export const getDayNumber = (dayKey: string): number =>
  Math.floor((dayKeyToMs(dayKey) - EPOCH_MS) / DAY_MS) + 1;

export const shiftDayKey = (dayKey: string, delta: number): string =>
  getUtcDayKey(new Date(dayKeyToMs(dayKey) + delta * DAY_MS));

export const getPreviousDayKey = (dayKey: string): string => shiftDayKey(dayKey, -1);

export const getMsUntilNextUtcDay = (now: Date = new Date()): number =>
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) -
  now.getTime();

type Rng = () => number;
type Range = readonly [number, number];

type StageSpec = {
  name: string;
  size: number;
  emitters: Range;
  mirrors: number;
  splitters: number;
  walls: number;
  portal: boolean;
  targets: Range;
  minRotatable: number;
  scramble: Range;
  mixed: boolean;
  minPar: number;
};

const SPECS: readonly StageSpec[] = [
  {
    name: 'Warmup',
    size: 5,
    emitters: [1, 1],
    mirrors: 4,
    splitters: 0,
    walls: 2,
    portal: false,
    targets: [1, 2],
    minRotatable: 3,
    scramble: [2, 3],
    mixed: false,
    minPar: 2,
  },
  {
    name: 'Prism Mix',
    size: 6,
    emitters: [2, 2],
    mirrors: 4,
    splitters: 1,
    walls: 3,
    portal: false,
    targets: [2, 3],
    minRotatable: 4,
    scramble: [3, 5],
    mixed: true,
    minPar: 3,
  },
  {
    name: 'Master Circuit',
    size: 7,
    emitters: [2, 3],
    mirrors: 5,
    splitters: 2,
    walls: 4,
    portal: true,
    targets: [3, 4],
    minRotatable: 6,
    scramble: [4, 6],
    mixed: true,
    minPar: 4,
  },
];

const randInt = (rng: Rng, lo: number, hi: number): number =>
  lo + Math.floor(rng() * (hi - lo + 1));

const shuffle = <T>(rng: Rng, items: readonly T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i];
    const b = out[j];
    if (a === undefined || b === undefined) continue;
    out[i] = b;
    out[j] = a;
  }
  return out;
};

const flip = (o: Orientation | undefined): Orientation => (o === 0 ? 1 : 0);

const buildStage = (spec: StageSpec, rng: Rng): StagePuzzle | null => {
  const { size } = spec;
  const total = size * size;
  const cells: Cell[] = Array.from({ length: total }, (): Cell => ({ kind: 'empty' }));
  const placed: Orientations = {};
  const noWall = new Set<number>();

  // Emitters on distinct border edges facing inward, with distinct primary colors.
  const emitterCount = randInt(rng, spec.emitters[0], spec.emitters[1]);
  const edges = shuffle(rng, [0, 1, 2, 3]).slice(0, emitterCount);
  const colors = shuffle(rng, [1, 2, 4]);
  edges.forEach((edge, n) => {
    const along = randInt(rng, 1, size - 2);
    let r: number;
    let c: number;
    let dir: Dir;
    if (edge === 0) {
      r = 0;
      c = along;
      dir = 2;
    } else if (edge === 1) {
      r = along;
      c = size - 1;
      dir = 3;
    } else if (edge === 2) {
      r = size - 1;
      c = along;
      dir = 0;
    } else {
      r = along;
      c = 0;
      dir = 1;
    }
    cells[r * size + c] = { kind: 'emitter', dir, color: colors[n] ?? 1 };
    noWall.add(r * size + c);
    noWall.add((r + DR[dir]) * size + (c + DC[dir]));
  });

  const emptyIndices = (): number[] => {
    const out: number[] = [];
    cells.forEach((cell, i) => {
      if (cell.kind === 'empty') out.push(i);
    });
    return out;
  };

  const wallCandidates = shuffle(
    rng,
    emptyIndices().filter((i) => !noWall.has(i))
  );
  for (let k = 0; k < spec.walls; k++) {
    const idx = wallCandidates[k];
    if (idx !== undefined) cells[idx] = { kind: 'wall' };
  }

  const items: ('mirror' | 'splitter' | 'portal')[] = [];
  for (let k = 0; k < spec.mirrors; k++) items.push('mirror');
  for (let k = 0; k < spec.splitters; k++) items.push('splitter');
  if (spec.portal) items.push('portal');

  for (const item of shuffle(rng, items)) {
    const sim = simulateBoard({ size, cells }, placed);
    const lit = emptyIndices().filter((i) => (sim.cellColors[i] ?? 0) > 0);
    const idx = lit[Math.floor(rng() * lit.length)];
    if (idx === undefined) return null;
    if (item === 'portal') {
      const others = emptyIndices().filter((i) => i !== idx);
      const other = others[Math.floor(rng() * others.length)];
      if (other === undefined) return null;
      cells[idx] = { kind: 'portal' };
      cells[other] = { kind: 'portal' };
    } else {
      cells[idx] = { kind: item };
      placed[cellKey(Math.floor(idx / size), idx % size)] = rng() < 0.5 ? 0 : 1;
    }
  }

  // Prune rotatable pieces that no beam touches; keep the puzzle crisp.
  const finalSim = simulateBoard({ size, cells }, placed);
  const solution: Orientations = {};
  let splitters = 0;
  for (let i = 0; i < total; i++) {
    const cell = cells[i];
    if (!cell) continue;
    const lit = (finalSim.cellColors[i] ?? 0) > 0;
    if (cell.kind === 'mirror' || cell.kind === 'splitter') {
      if (!lit) {
        cells[i] = { kind: 'empty' };
      } else {
        const key = cellKey(Math.floor(i / size), i % size);
        solution[key] = placed[key] ?? 0;
        if (cell.kind === 'splitter') splitters++;
      }
    } else if (cell.kind === 'portal' && !lit) {
      return null;
    }
  }
  const keys = Object.keys(solution);
  if (keys.length < spec.minRotatable) return null;
  if (spec.splitters > 0 && splitters === 0) return null;

  // Scramble some tiles to create the starting position.
  const k = Math.min(randInt(rng, spec.scramble[0], spec.scramble[1]), keys.length);
  const flipped = new Set(shuffle(rng, keys).slice(0, k));
  const initial: Orientations = {};
  for (const key of keys) {
    initial[key] = flipped.has(key) ? flip(solution[key]) : (solution[key] ?? 0);
  }

  // Targets sit on cells whose light differs between start and solved state.
  const simSolved = simulateBoard({ size, cells }, solution);
  const simStart = simulateBoard({ size, cells }, initial);
  const candidates: number[] = [];
  cells.forEach((cell, i) => {
    const solvedColor = simSolved.cellColors[i] ?? 0;
    if (cell.kind === 'empty' && solvedColor > 0 && solvedColor !== (simStart.cellColors[i] ?? 0)) {
      candidates.push(i);
    }
  });
  const mixedCandidates = candidates.filter((i) => popcount(simSolved.cellColors[i] ?? 0) >= 2);
  if (spec.mixed && mixedCandidates.length === 0) return null;
  const wanted = randInt(rng, spec.targets[0], spec.targets[1]);
  const chosen: number[] = [];
  if (spec.mixed) {
    const first = shuffle(rng, mixedCandidates)[0];
    if (first !== undefined) chosen.push(first);
  }
  const near = (a: number, b: number): boolean =>
    Math.abs(Math.floor(a / size) - Math.floor(b / size)) +
      Math.abs((a % size) - (b % size)) <
    2;
  const pool = shuffle(rng, candidates).filter((i) => !chosen.includes(i));
  for (const i of pool) {
    if (chosen.length >= wanted) break;
    if (!chosen.some((j) => near(i, j))) chosen.push(i);
  }
  for (const i of pool) {
    if (chosen.length >= wanted) break;
    if (!chosen.includes(i)) chosen.push(i);
  }
  if (chosen.length < spec.targets[0]) return null;
  for (const i of chosen) {
    cells[i] = { kind: 'target', color: simSolved.cellColors[i] ?? 1 };
  }

  const puzzle: StagePuzzle = { name: spec.name, size, cells, initial, solution, par: 0 };
  const analysis = analyzePuzzle(puzzle);
  if (!analysis.best || analysis.minMoves < spec.minPar) return null;
  return { ...puzzle, solution: analysis.best, par: analysis.minMoves };
};

/** Tiny always-solvable emergency layout; the stress test proves it is never needed. */
const fallbackStage = (spec: StageSpec): StagePuzzle => {
  const { size } = spec;
  const cells: Cell[] = Array.from({ length: size * size }, (): Cell => ({ kind: 'empty' }));
  cells[1 * size + 0] = { kind: 'emitter', dir: 1, color: 1 };
  cells[1 * size + 2] = { kind: 'mirror' };
  cells[0 * size + 2] = { kind: 'target', color: 1 };
  const key = cellKey(1, 2);
  const puzzle: StagePuzzle = {
    name: spec.name,
    size,
    cells,
    initial: { [key]: 1 },
    solution: { [key]: 0 },
    par: 1,
  };
  const analysis = analyzePuzzle(puzzle);
  return { ...puzzle, solution: analysis.best ?? puzzle.solution, par: Math.max(1, analysis.minMoves) };
};

const MAX_ATTEMPTS = 800;

export type StageGeneration = { puzzle: StagePuzzle; attempts: number; fallback: boolean };

export const generateStageWithInfo = (dayKey: string, stageIndex: number): StageGeneration => {
  const spec = SPECS[stageIndex];
  if (!spec) throw new Error(`Unknown stage ${stageIndex}`);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = mulberry32(hashString(`${dayKey}|${stageIndex}|${attempt}`));
    const puzzle = buildStage(spec, rng);
    if (puzzle) return { puzzle, attempts: attempt + 1, fallback: false };
  }
  return { puzzle: fallbackStage(spec), attempts: MAX_ATTEMPTS, fallback: true };
};

const packCache = new Map<string, DailyPack>();

export const generateDailyPack = (dayKey: string): DailyPack => {
  const cached = packCache.get(dayKey);
  if (cached) return cached;
  const pack: DailyPack = {
    dayKey,
    dayNumber: getDayNumber(dayKey),
    stages: SPECS.map((_, i) => generateStageWithInfo(dayKey, i).puzzle),
  };
  if (packCache.size > 64) packCache.clear();
  packCache.set(dayKey, pack);
  return pack;
};

export const STAGE_COUNT = SPECS.length;

export type ShareInput = {
  dayNumber: number;
  stageMoves: readonly number[];
  stagePars: readonly number[];
  hintsUsed: number;
  streak: number;
  elapsedMs?: number;
  rank?: number | null;
  solvers?: number;
};

export const getRankTier = (
  totalMoves: number,
  par: number,
  hintsUsed: number
): RankTier => {
  if (totalMoves <= par && hintsUsed === 0) {
    return { id: 'master', title: 'Prism Master', emoji: '💎' };
  }
  if (totalMoves <= par + 2) {
    return { id: 'ace', title: 'Photon Ace', emoji: '⚡' };
  }
  if (totalMoves <= par + 5) {
    return { id: 'crafter', title: 'Light Crafter', emoji: '✨' };
  }
  return { id: 'seeker', title: 'Beam Seeker', emoji: '🔦' };
};

export const getPercentile = (
  rank: number | null,
  solvers: number
): number | null => {
  if (rank == null || rank < 1 || solvers < 5) return null;
  return Math.max(1, Math.min(99, Math.ceil((rank / solvers) * 100)));
};

const STAGE_BADGES = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'] as const;

/** Spoiler-free emoji card for Reddit comments. */
export const formatShareText = (input: ShareInput): string => {
  const totalMoves = input.stageMoves.reduce((a, b) => a + b, 0);
  const totalPar = input.stagePars.reduce((a, b) => a + b, 0);
  const tier = getRankTier(totalMoves, totalPar, input.hintsUsed);
  const stages = input.stageMoves
    .map((m, i) => {
      const badge = STAGE_BADGES[i] ?? `${i + 1}.`;
      const par = input.stagePars[i] ?? m;
      const square = m <= par ? '🟩' : m <= par + 2 ? '🟨' : '🟧';
      return `${badge}${square}`;
    })
    .join(' ');
  const pct = getPercentile(input.rank ?? null, input.solvers ?? 0);
  const stats = [`${totalMoves} moves (par ${totalPar})`];
  if (input.elapsedMs !== undefined && Number.isFinite(input.elapsedMs)) {
    stats.push(`${Math.round(input.elapsedMs / 1000)}s`);
  }
  if (pct !== null) stats.push(`Top ${pct}%`);

  const lines = [
    `⚡ Prism Pulse #${input.dayNumber} — ${tier.emoji} ${tier.title}`,
    stages,
    stats.join(' · '),
  ];
  const extras: string[] = [];
  if (input.hintsUsed > 0) {
    extras.push(`💡 ${input.hintsUsed} hint${input.hintsUsed === 1 ? '' : 's'}`);
  }
  if (input.streak > 1) extras.push(`🔥 ${input.streak}-day streak`);
  if (extras.length > 0) lines.push(extras.join(' · '));
  return lines.join('\n');
};
