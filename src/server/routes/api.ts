import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import {
  formatShareText,
  generateDailyPack,
  getDayNumber,
  getPreviousDayKey,
  getUtcDayKey,
  isValidDayKey,
  STAGE_COUNT,
} from '../../shared/daily';
import { hamming, rotatableKeys, simulateBoard } from '../../shared/engine';
import type {
  CommunityStats,
  CompleteRequest,
  CompleteResponse,
  DayState,
  ErrorResponse,
  InitResponse,
  LeaderboardEntry,
  PlayerResult,
  ShareCommentResponse,
  StreakEntry,
} from '../../shared/api';
import { HIST_LABELS } from '../../shared/api';
import type { Orientations } from '../../shared/types';

export const api = new Hono();

const MAX_ELAPSED = 999_999;
const KEY_TTL_SECONDS = 60 * 60 * 24 * 45;

const k = {
  solvers: (d: string) => `pp:day:${d}:solvers`,
  totalMoves: (d: string) => `pp:day:${d}:totalMoves`,
  hist: (d: string) => `pp:day:${d}:hist`,
  board: (d: string) => `pp:day:${d}:lb`,
  done: (d: string) => `pp:day:${d}:done`,
  stats: (u: string) => `pp:user:${u}:stats`,
  streaks: () => 'pp:all:streaks',
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const bucketOf = (over: number): number => {
  if (over <= 0) return 0;
  if (over <= 2) return 1;
  if (over <= 5) return 2;
  if (over <= 10) return 3;
  return 4;
};

const num = (v: string | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const parseResult = (raw: string | undefined): PlayerResult | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRecord(v) || !Array.isArray(v['stageMoves'])) return null;
    return {
      dayKey: String(v['dayKey']),
      stageMoves: v['stageMoves'].map((m) => Number(m)),
      totalMoves: Number(v['totalMoves']),
      par: Number(v['par']),
      elapsedMs: Number(v['elapsedMs']),
      hintsUsed: Number(v['hintsUsed']),
    };
  } catch {
    return null;
  }
};

const loadDayState = async (dayKey: string): Promise<DayState> => {
  const userId = context.userId;
  const [solversRaw, movesRaw, histRaw, board, streakBoard, stats, doneRaw, rawUsername] =
    await Promise.all([
      redis.get(k.solvers(dayKey)),
      redis.get(k.totalMoves(dayKey)),
      redis.hGetAll(k.hist(dayKey)),
      redis.zRange(k.board(dayKey), 0, 9, { by: 'rank' }),
      redis.zRange(k.streaks(), 0, 9, { by: 'rank', reverse: true }),
      userId ? redis.hGetAll(k.stats(userId)) : Promise.resolve<Record<string, string>>({}),
      userId ? redis.hGet(k.done(dayKey), userId) : Promise.resolve(undefined),
      reddit.getCurrentUsername().catch(() => undefined),
    ]);

  const username = rawUsername;
  const [rawRank, snoovatarUrl] = username
    ? await Promise.all([
        redis.zRank(k.board(dayKey), username).catch(() => undefined),
        reddit.getSnoovatarUrl(username).catch(() => undefined),
      ])
    : [undefined, undefined];

  const solvers = num(solversRaw);
  const totalMoves = num(movesRaw);
  const histogram = HIST_LABELS.map((_, i) => num(histRaw[String(i)]));
  const community: CommunityStats = {
    solvers,
    avgMoves: solvers > 0 ? Math.round((totalMoves / solvers) * 10) / 10 : 0,
    histogram,
  };
  const leaderboard: LeaderboardEntry[] = board.map((entry, i) => ({
    rank: i + 1,
    username: entry.member,
    totalMoves: Math.floor(entry.score / 1_000_000),
    elapsedMs: entry.score % 1_000_000,
  }));
  const streakLeaderboard: StreakEntry[] = streakBoard.map((entry, i) => ({
    rank: i + 1,
    username: entry.member,
    streak: Math.floor(entry.score / 100_000),
    totalSolved: entry.score % 100_000,
  }));

  const lastDay = stats['lastDay'];
  const today = getUtcDayKey();
  const alive = lastDay === today || lastDay === getPreviousDayKey(today);
  return {
    dayKey,
    dayNumber: getDayNumber(dayKey),
    username: username ?? 'anonymous',
    ...(snoovatarUrl ? { snoovatarUrl } : {}),
    streak: alive ? num(stats['streak']) : 0,
    maxStreak: num(stats['maxStreak']),
    totalSolved: num(stats['totalSolved']),
    playerRank: typeof rawRank === 'number' ? rawRank + 1 : null,
    result: parseResult(doneRaw),
    community,
    leaderboard,
    streakLeaderboard,
  };
};

const resolveDay = (raw: string | undefined): string | null => {
  const today = getUtcDayKey();
  const dayKey = raw ?? today;
  if (!isValidDayKey(dayKey) || dayKey > today) return null;
  return dayKey;
};

api.get('/init', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is required' }, 400);
  }
  const dayKey = resolveDay(c.req.query('day'));
  if (!dayKey) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Invalid day' }, 400);
  }
  try {
    const state = await loadDayState(dayKey);
    return c.json<InitResponse>({ type: 'init', postId, ...state });
  } catch (error) {
    console.error('init failed', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Init failed' }, 400);
  }
});

const parseComplete = (body: unknown): CompleteRequest | null => {
  if (!isRecord(body)) return null;
  const { dayKey, orientations, stageMoves, elapsedMs, hintsUsed } = body;
  if (typeof dayKey !== 'string' || !isValidDayKey(dayKey)) return null;
  if (!Array.isArray(orientations) || orientations.length !== STAGE_COUNT) return null;
  if (!Array.isArray(stageMoves) || stageMoves.length !== STAGE_COUNT) return null;
  const moves: number[] = [];
  for (const m of stageMoves) {
    if (typeof m !== 'number' || !Number.isInteger(m) || m < 0 || m > 10_000) return null;
    moves.push(m);
  }
  const parsed: Orientations[] = [];
  for (const o of orientations) {
    if (!isRecord(o)) return null;
    const clean: Orientations = {};
    for (const [key, value] of Object.entries(o)) {
      if (value !== 0 && value !== 1) return null;
      clean[key] = value;
    }
    parsed.push(clean);
  }
  const elapsed = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) ? elapsedMs : MAX_ELAPSED;
  const hints = typeof hintsUsed === 'number' && Number.isInteger(hintsUsed) && hintsUsed >= 0 ? hintsUsed : 0;
  return {
    dayKey,
    orientations: parsed,
    stageMoves: moves,
    elapsedMs: Math.max(0, Math.min(MAX_ELAPSED, Math.round(elapsed))),
    hintsUsed: Math.min(hints, 99),
  };
};

api.post('/complete', async (c) => {
  const body = parseComplete(await c.req.json().catch(() => null));
  if (!body) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Bad request' }, 400);
  }
  const today = getUtcDayKey();
  if (body.dayKey > today) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Future day' }, 400);
  }

  // Re-simulate every stage server-side so results cannot be faked.
  const pack = generateDailyPack(body.dayKey);
  let par = 0;
  for (let i = 0; i < STAGE_COUNT; i++) {
    const stage = pack.stages[i];
    const submitted = body.orientations[i];
    const moves = body.stageMoves[i];
    if (!stage || !submitted || moves === undefined) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Bad stage' }, 400);
    }
    const final: Orientations = {};
    for (const key of rotatableKeys(stage)) final[key] = submitted[key] ?? 0;
    if (!simulateBoard(stage, final).solved) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Stage not solved' }, 400);
    }
    const distance = hamming(stage.initial, final);
    if (moves < distance || (moves - distance) % 2 !== 0) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Invalid move count' }, 400);
    }
    par += stage.par;
  }

  const totalMoves = body.stageMoves.reduce((a, b) => a + b, 0);
  const userId = context.userId;
  const practice = body.dayKey !== today || !userId;
  const result: PlayerResult = {
    dayKey: body.dayKey,
    stageMoves: body.stageMoves,
    totalMoves,
    par,
    elapsedMs: body.elapsedMs,
    hintsUsed: body.hintsUsed,
  };

  let recorded = false;
  let streak = 0;
  if (!practice && userId) {
    const isNew = await redis.hSetNX(k.done(body.dayKey), userId, JSON.stringify(result));
    if (isNew === 1) {
      recorded = true;
      const username = (await reddit.getCurrentUsername().catch(() => undefined)) ?? 'anonymous';
      const stats = await redis.hGetAll(k.stats(userId));
      const last = stats['lastDay'];
      streak =
        last === getPreviousDayKey(body.dayKey)
          ? num(stats['streak']) + 1
          : last === body.dayKey
            ? num(stats['streak'])
            : 1;
      const nextTotalSolved = num(stats['totalSolved']) + 1;
      await Promise.all([
        redis.incrBy(k.solvers(body.dayKey), 1),
        redis.incrBy(k.totalMoves(body.dayKey), totalMoves),
        redis.hIncrBy(k.hist(body.dayKey), String(bucketOf(totalMoves - par)), 1),
        redis.zAdd(k.board(body.dayKey), {
          member: username,
          score: totalMoves * 1_000_000 + body.elapsedMs,
        }),
        redis.zAdd(k.streaks(), {
          member: username,
          score: streak * 100_000 + nextTotalSolved,
        }),
        redis.hSet(k.stats(userId), {
          streak: String(streak),
          maxStreak: String(Math.max(streak, num(stats['maxStreak']))),
          lastDay: body.dayKey,
          totalSolved: String(nextTotalSolved),
        }),
      ]);
      await Promise.all([
        redis.expire(k.solvers(body.dayKey), KEY_TTL_SECONDS),
        redis.expire(k.totalMoves(body.dayKey), KEY_TTL_SECONDS),
        redis.expire(k.hist(body.dayKey), KEY_TTL_SECONDS),
        redis.expire(k.board(body.dayKey), KEY_TTL_SECONDS),
        redis.expire(k.done(body.dayKey), KEY_TTL_SECONDS),
      ]);
    }
  }

  const state = await loadDayState(body.dayKey);
  const shown = state.result ?? result;
  const shareText = formatShareText({
    dayNumber: state.dayNumber,
    stageMoves: shown.stageMoves,
    stagePars: pack.stages.map((s) => s.par),
    hintsUsed: shown.hintsUsed,
    streak: state.streak || streak,
    elapsedMs: shown.elapsedMs,
    rank: state.playerRank,
    solvers: state.community.solvers,
  });
  return c.json<CompleteResponse>({
    type: 'complete',
    recorded,
    practice,
    shareText,
    ...state,
    result: shown,
  });
});

api.post('/share-comment', async (c) => {
  const raw: unknown = await c.req.json().catch(() => null);
  const dayKey = isRecord(raw) && typeof raw['dayKey'] === 'string' ? raw['dayKey'] : null;
  const { postId } = context;
  if (!dayKey || !isValidDayKey(dayKey) || !postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Bad request' }, 400);
  }
  const state = await loadDayState(dayKey);
  if (!state.result) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Solve the puzzle first' }, 400);
  }
  const pack = generateDailyPack(dayKey);
  const shareText = formatShareText({
    dayNumber: state.dayNumber,
    stageMoves: state.result.stageMoves,
    stagePars: pack.stages.map((s) => s.par),
    hintsUsed: state.result.hintsUsed,
    streak: state.streak,
    elapsedMs: state.result.elapsedMs,
    rank: state.playerRank,
    solvers: state.community.solvers,
  });
  try {
    await reddit.submitComment({ id: postId, text: shareText, runAs: 'USER' });
    return c.json<ShareCommentResponse>({ type: 'share', ok: true, fallbackCopy: false, shareText });
  } catch (error) {
    console.error('share comment failed', error);
    return c.json<ShareCommentResponse>({ type: 'share', ok: false, fallbackCopy: true, shareText });
  }
});
