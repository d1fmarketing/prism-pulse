import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePuzzle,
  hamming,
  popcount,
  reflect,
  rotatableKeys,
  simulateBoard,
  toggleOrientation,
} from './engine.ts';
import {
  STAGE_COUNT,
  formatShareText,
  generateDailyPack,
  generateStageWithInfo,
  getDayNumber,
  getPercentile,
  getPreviousDayKey,
  getRankTier,
  isValidDayKey,
  shiftDayKey,
} from './daily.ts';
import type { Cell, Orientations, StagePuzzle } from './types.ts';

const board = (
  size: number,
  entries: Record<string, Cell>
): Pick<StagePuzzle, 'size' | 'cells'> => {
  const cells: Cell[] = Array.from({ length: size * size }, (): Cell => ({ kind: 'empty' }));
  for (const [key, cell] of Object.entries(entries)) {
    const [r, c] = key.split(',').map(Number);
    cells[(r ?? 0) * size + (c ?? 0)] = cell;
  }
  return { size, cells };
};

describe('reflection', () => {
  it('"/" maps N<->E and S<->W', () => {
    assert.equal(reflect(0, 0), 1);
    assert.equal(reflect(0, 1), 0);
    assert.equal(reflect(0, 2), 3);
    assert.equal(reflect(0, 3), 2);
  });
  it('"\\" maps N<->W and S<->E', () => {
    assert.equal(reflect(1, 0), 3);
    assert.equal(reflect(1, 1), 2);
    assert.equal(reflect(1, 2), 1);
    assert.equal(reflect(1, 3), 0);
  });
  it('mirror steers the beam to the target only in the right orientation', () => {
    const b = board(5, {
      '2,0': { kind: 'emitter', dir: 1, color: 1 },
      '2,2': { kind: 'mirror' },
      '0,2': { kind: 'target', color: 1 },
    });
    assert.equal(simulateBoard(b, { '2,2': 0 }).solved, true);
    assert.equal(simulateBoard(b, { '2,2': 1 }).solved, false);
  });
});

describe('splitters, colors, portals', () => {
  it('splitter transmits and reflects', () => {
    const b = board(5, {
      '2,0': { kind: 'emitter', dir: 1, color: 1 },
      '2,2': { kind: 'splitter' },
      '2,4': { kind: 'target', color: 1 },
      '0,2': { kind: 'target', color: 1 },
    });
    assert.equal(simulateBoard(b, { '2,2': 0 }).litCount, 2);
  });
  it('additive color mixing', () => {
    const b = board(5, {
      '0,2': { kind: 'emitter', dir: 2, color: 1 },
      '2,0': { kind: 'emitter', dir: 1, color: 4 },
      '2,2': { kind: 'target', color: 5 },
    });
    const sim = simulateBoard(b, {});
    assert.equal(sim.solved, true);
    assert.equal(sim.targets[0]?.received, 5);
    const wrong = board(5, {
      '0,2': { kind: 'emitter', dir: 2, color: 1 },
      '2,0': { kind: 'emitter', dir: 1, color: 4 },
      '2,2': { kind: 'target', color: 1 },
    });
    assert.equal(simulateBoard(wrong, {}).solved, false);
    assert.equal(popcount(7), 3);
  });
  it('portals teleport preserving direction', () => {
    const b = board(5, {
      '1,0': { kind: 'emitter', dir: 1, color: 2 },
      '1,2': { kind: 'portal' },
      '3,3': { kind: 'portal' },
      '3,4': { kind: 'target', color: 2 },
    });
    assert.equal(simulateBoard(b, {}).solved, true);
  });
  it('light loops terminate', () => {
    const b = board(5, {
      '1,0': { kind: 'emitter', dir: 1, color: 1 },
      '1,1': { kind: 'splitter' },
      '1,3': { kind: 'splitter' },
      '3,3': { kind: 'splitter' },
      '3,1': { kind: 'splitter' },
    });
    const o: Orientations = { '1,1': 1, '1,3': 0, '3,3': 1, '3,1': 0 };
    const sim = simulateBoard(b, o);
    assert.ok(sim.segments.length < 500);
  });
});

describe('daily helpers', () => {
  it('numbers days from the hackathon epoch', () => {
    assert.equal(getDayNumber('2026-11-11'), 1);
    assert.equal(getDayNumber('2026-11-25'), 15);
    assert.equal(getPreviousDayKey('2026-12-01'), '2026-11-30');
    assert.equal(shiftDayKey('2026-11-30', 1), '2026-12-01');
    assert.equal(isValidDayKey('2026-02-30'), false);
    assert.equal(isValidDayKey('2026-11-25'), true);
  });
});

describe('daily generator stress test', () => {
  it('produces solvable, non-trivial, deterministic puzzles for 100 days', () => {
    for (let day = 0; day < 100; day++) {
      const dayKey = shiftDayKey('2026-11-11', day);
      const pack = generateDailyPack(dayKey);
      assert.equal(pack.stages.length, STAGE_COUNT);
      for (let s = 0; s < STAGE_COUNT; s++) {
        const info = generateStageWithInfo(dayKey, s);
        assert.equal(info.fallback, false, `fallback used on ${dayKey} stage ${s}`);
        const again = generateStageWithInfo(dayKey, s);
        assert.equal(JSON.stringify(again.puzzle), JSON.stringify(info.puzzle));
        const p = info.puzzle;
        assert.equal(simulateBoard(p, p.initial).solved, false, `${dayKey}/${s} starts solved`);
        assert.equal(simulateBoard(p, p.solution).solved, true, `${dayKey}/${s} unsolvable`);
        assert.ok(p.par >= 2, `${dayKey}/${s} par too low`);
        assert.equal(analyzePuzzle(p).minMoves, p.par);
        const solved = simulateBoard(p, p.solution);
        if (s >= 1) {
          assert.ok(solved.targets.some((t) => popcount(t.required) >= 2), `${dayKey}/${s} no mixed target`);
          assert.ok(p.cells.some((c) => c.kind === 'splitter'), `${dayKey}/${s} no splitter`);
        }
        if (s === 2) {
          assert.equal(p.cells.filter((c) => c.kind === 'portal').length, 2);
        }
      }
    }
  });
});

describe('rank tiers, percentiles, share text, and move parity', () => {
  it('assigns rank tiers based on moves relative to par and hints', () => {
    assert.deepEqual(getRankTier(9, 9, 0), { id: 'master', title: 'Prism Master', emoji: '💎' });
    assert.deepEqual(getRankTier(8, 9, 0), { id: 'master', title: 'Prism Master', emoji: '💎' });
    assert.deepEqual(getRankTier(9, 9, 1), { id: 'ace', title: 'Photon Ace', emoji: '⚡' });
    assert.deepEqual(getRankTier(11, 9, 0), { id: 'ace', title: 'Photon Ace', emoji: '⚡' });
    assert.deepEqual(getRankTier(14, 9, 0), { id: 'crafter', title: 'Light Crafter', emoji: '✨' });
    assert.deepEqual(getRankTier(15, 9, 0), { id: 'seeker', title: 'Beam Seeker', emoji: '🔦' });
  });

  it('computes clamped top percentile only when enough solvers exist', () => {
    assert.equal(getPercentile(null, 100), null);
    assert.equal(getPercentile(0, 100), null);
    assert.equal(getPercentile(1, 4), null);
    assert.equal(getPercentile(1, 100), 1);
    assert.equal(getPercentile(10, 100), 10);
    assert.equal(getPercentile(1, 5), 20);
    assert.equal(getPercentile(100, 100), 99);
  });

  it('formats spoiler-free share cards with stage indicators, tier, time, percentile, and streak', () => {
    const rich = formatShareText({
      dayNumber: 21,
      stageMoves: [2, 5, 10],
      stagePars: [2, 3, 4],
      hintsUsed: 1,
      streak: 4,
      elapsedMs: 42_400,
      rank: 3,
      solvers: 50,
    });
    assert.match(rich, /Prism Pulse #21/);
    assert.match(rich, /🔦 Beam Seeker/);
    assert.match(rich, /1️⃣🟩\s*2️⃣🟨\s*3️⃣🟧/);
    assert.match(rich, /17 moves \(par 9\)/);
    assert.match(rich, /42s/);
    assert.match(rich, /Top 6%/);
    assert.match(rich, /💡 1 hint/);
    assert.match(rich, /🔥 4-day streak/);
    assert.equal(/[\\/]|\d,\d/.test(rich), false);

    const minimal = formatShareText({
      dayNumber: 21,
      stageMoves: [2, 3, 4],
      stagePars: [2, 3, 4],
      hintsUsed: 0,
      streak: 1,
      rank: 1,
      solvers: 3,
    });
    assert.match(minimal, /💎 Prism Master/);
    assert.match(minimal, /1️⃣🟩\s*2️⃣🟩\s*3️⃣🟩/);
    assert.equal(minimal.includes('Top '), false);
    assert.equal(minimal.includes('hint'), false);
    assert.equal(minimal.includes('streak'), false);
  });

  it('preserves server move-parity invariants across rotate, undo, and restart', () => {
    const puzzle = generateDailyPack('2026-12-01').stages[2];
    assert.ok(puzzle);
    const keys = rotatableKeys(puzzle);
    assert.ok(keys.length >= 2);

    let current: Orientations = { ...puzzle.initial };
    let moves = 0;
    const history: string[] = [];

    const checkParity = (): void => {
      const distance = hamming(puzzle.initial, current);
      assert.ok(moves >= distance, `moves (${moves}) < distance (${distance})`);
      assert.equal((moves - distance) % 2, 0, `parity violated: moves=${moves}, dist=${distance}`);
    };

    const rotate = (key: string): void => {
      current = { ...current, [key]: toggleOrientation(current[key] ?? 0) };
      moves += 1;
      history.push(key);
      checkParity();
    };

    const undo = (): void => {
      const key = history.pop();
      assert.ok(key);
      current = { ...current, [key]: toggleOrientation(current[key] ?? 0) };
      moves += 1;
      checkParity();
    };

    const restart = (): void => {
      moves += hamming(current, puzzle.initial);
      current = { ...puzzle.initial };
      history.length = 0;
      checkParity();
    };

    rotate(keys[0]!);
    rotate(keys[1]!);
    undo();
    rotate(keys[0]!);
    restart();
    rotate(keys[0]!);
    undo();

    for (const key of keys) {
      if ((current[key] ?? 0) !== (puzzle.solution[key] ?? 0)) {
        rotate(key);
      }
    }

    assert.equal(simulateBoard(puzzle, current).solved, true);
    checkParity();
  });
});
