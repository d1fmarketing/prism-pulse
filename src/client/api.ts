import { HIST_LABELS } from '../shared/api';
import type {
  CompleteRequest,
  CompleteResponse,
  DayState,
  InitResponse,
  LeaderboardEntry,
  PlayerResult,
  ShareCommentResponse,
  StreakEntry,
} from '../shared/api';
import {
  formatShareText,
  generateDailyPack,
  getDayNumber,
  getPreviousDayKey,
  getUtcDayKey,
} from '../shared/daily';
import { hashString } from '../shared/engine';

export type Mode = 'reddit' | 'local';
export type InitResult = { mode: Mode; state: DayState; postId: string };

/* ---------- Local preview mode (plain browser, outside Reddit) ---------- */

type LocalStore = {
  results: Record<string, PlayerResult>;
  streak: number;
  maxStreak: number;
  lastDay: string;
  totalSolved: number;
};

const STORE_KEY = 'pp:local:v1';
const emptyStore = (): LocalStore => ({
  results: {},
  streak: 0,
  maxStreak: 0,
  lastDay: '',
  totalSolved: 0,
});

const readStore = (): LocalStore => {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return emptyStore();
    const parsed: LocalStore = JSON.parse(raw);
    return { ...emptyStore(), ...parsed };
  } catch {
    return emptyStore();
  }
};

const writeStore = (store: LocalStore): void => {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // storage unavailable - preview data simply will not persist
  }
};

const NAMES = ['prism_fox', 'lumen_owl', 'glass_cat', 'photon_pie', 'refract_ed'];
const LOCAL_USER = 'you (local preview)';

const localState = (dayKey: string): DayState => {
  const store = readStore();
  const pack = generateDailyPack(dayKey);
  const par = pack.stages.reduce((sum, s) => sum + s.par, 0);
  const h = hashString(dayKey);
  const baseSolvers = 180 + (h % 700);
  const result = store.results[dayKey] ?? null;
  const solvers = result ? baseSolvers + 1 : baseSolvers;
  const shares = [0.28, 0.34, 0.24, 0.1];
  const head = shares.map((share) => Math.floor(solvers * share));
  const histogram = HIST_LABELS.map((_, i) =>
    i < head.length ? (head[i] ?? 0) : solvers - head.reduce((a, b) => a + b, 0)
  );
  const sampleBoard = NAMES.map((username, i) => ({
    username,
    totalMoves: par + i + (h % 2),
    elapsedMs: 41_000 + i * 9_000,
  }));
  let playerRank: number | null = null;
  if (result) {
    const merged = [
      ...sampleBoard,
      { username: LOCAL_USER, totalMoves: result.totalMoves, elapsedMs: result.elapsedMs },
    ].sort(
      (a, b) => a.totalMoves * 1_000_000 + a.elapsedMs - (b.totalMoves * 1_000_000 + b.elapsedMs)
    );
    const idx = merged.findIndex((e) => e.username === LOCAL_USER);
    playerRank = idx >= 0 && idx < 5 ? idx + 1 : Math.min(solvers, Math.max(6, (result.totalMoves - par + 2) * 5));
    sampleBoard.splice(0, sampleBoard.length, ...merged.slice(0, 5));
  }
  const leaderboard: LeaderboardEntry[] = sampleBoard.map((entry, i) => ({
    rank: i + 1,
    ...entry,
  }));

  const today = getUtcDayKey();
  const alive = store.lastDay === today || store.lastDay === getPreviousDayKey(today);
  const streak = alive ? store.streak : 0;

  const sampleStreaks = NAMES.map((username, i) => ({
    username,
    streak: 14 - i * 2 + (h % 3),
    totalSolved: 22 - i * 3 + (h % 5),
  }));
  if (streak > 0) {
    sampleStreaks.push({ username: LOCAL_USER, streak, totalSolved: store.totalSolved });
  }
  const streakLeaderboard: StreakEntry[] = sampleStreaks
    .sort((a, b) => b.streak * 100_000 + b.totalSolved - (a.streak * 100_000 + a.totalSolved))
    .slice(0, 5)
    .map((entry, i) => ({ rank: i + 1, ...entry }));

  return {
    dayKey,
    dayNumber: getDayNumber(dayKey),
    username: LOCAL_USER,
    streak,
    maxStreak: store.maxStreak,
    totalSolved: store.totalSolved,
    playerRank,
    result,
    community: { solvers, avgMoves: par + 3.4, histogram },
    leaderboard,
    streakLeaderboard,
  };
};

const localComplete = (req: CompleteRequest): CompleteResponse => {
  const store = readStore();
  const today = getUtcDayKey();
  const pack = generateDailyPack(req.dayKey);
  const par = pack.stages.reduce((sum, s) => sum + s.par, 0);
  const practice = req.dayKey !== today;
  let recorded = false;
  if (!practice && !store.results[req.dayKey]) {
    recorded = true;
    store.results[req.dayKey] = {
      dayKey: req.dayKey,
      stageMoves: req.stageMoves,
      totalMoves: req.stageMoves.reduce((a, b) => a + b, 0),
      par,
      elapsedMs: req.elapsedMs,
      hintsUsed: req.hintsUsed,
    };
    store.streak = store.lastDay === getPreviousDayKey(req.dayKey) ? store.streak + 1 : 1;
    store.maxStreak = Math.max(store.maxStreak, store.streak);
    store.lastDay = req.dayKey;
    store.totalSolved += 1;
    writeStore(store);
  }
  const state = localState(req.dayKey);
  const result: PlayerResult = state.result ?? {
    dayKey: req.dayKey,
    stageMoves: req.stageMoves,
    totalMoves: req.stageMoves.reduce((a, b) => a + b, 0),
    par,
    elapsedMs: req.elapsedMs,
    hintsUsed: req.hintsUsed,
  };
  return {
    type: 'complete',
    recorded,
    practice,
    shareText: formatShareText({
      dayNumber: state.dayNumber,
      stageMoves: result.stageMoves,
      stagePars: pack.stages.map((s) => s.par),
      hintsUsed: result.hintsUsed,
      streak: state.streak,
      elapsedMs: result.elapsedMs,
      rank: state.playerRank,
      solvers: state.community.solvers,
    }),
    ...state,
    result,
  };
};

/* ---------- API facade ---------- */

export const fetchInit = async (dayKey: string): Promise<InitResult> => {
  try {
    const res = await fetch(`/api/init?day=${encodeURIComponent(dayKey)}`);
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && type.includes('application/json')) {
      const data: InitResponse = await res.json();
      if (data.type === 'init') return { mode: 'reddit', state: data, postId: data.postId };
    }
  } catch {
    // not running inside Reddit - fall through to local preview
  }
  return { mode: 'local', state: localState(dayKey), postId: 'local' };
};

export const postComplete = async (
  mode: Mode,
  req: CompleteRequest
): Promise<CompleteResponse | null> => {
  if (mode === 'local') return localComplete(req);
  try {
    const res = await fetch('/api/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (!res.ok) return null;
    const data: CompleteResponse = await res.json();
    return data.type === 'complete' ? data : null;
  } catch {
    return null;
  }
};

export const postShare = async (
  mode: Mode,
  dayKey: string,
  fallbackText: string
): Promise<ShareCommentResponse> => {
  if (mode === 'reddit') {
    try {
      const res = await fetch('/api/share-comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dayKey }),
      });
      if (res.ok) {
        const data: ShareCommentResponse = await res.json();
        if (data.type === 'share') return data;
      }
    } catch {
      // fall through to copy fallback
    }
  }
  return { type: 'share', ok: false, fallbackCopy: true, shareText: fallbackText };
};
