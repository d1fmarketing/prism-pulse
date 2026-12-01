import type { Orientations } from './types.ts';

export const HIST_LABELS = ['≤ par', '+1–2', '+3–5', '+6–10', '+11+'] as const;

export type PlayerResult = {
  dayKey: string;
  stageMoves: number[];
  totalMoves: number;
  par: number;
  elapsedMs: number;
  hintsUsed: number;
};

export type CommunityStats = {
  solvers: number;
  avgMoves: number;
  /** Counts per HIST_LABELS bucket. */
  histogram: number[];
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  totalMoves: number;
  elapsedMs: number;
};

export type StreakEntry = {
  rank: number;
  username: string;
  streak: number;
  totalSolved: number;
};

export type RankTier = {
  id: 'master' | 'ace' | 'crafter' | 'seeker';
  title: string;
  emoji: string;
};

export type DayState = {
  dayKey: string;
  dayNumber: number;
  username: string;
  snoovatarUrl?: string;
  streak: number;
  maxStreak: number;
  totalSolved: number;
  playerRank: number | null;
  result: PlayerResult | null;
  community: CommunityStats;
  leaderboard: LeaderboardEntry[];
  streakLeaderboard: StreakEntry[];
};

export type InitResponse = DayState & { type: 'init'; postId: string };

export type CompleteRequest = {
  dayKey: string;
  orientations: Orientations[];
  stageMoves: number[];
  elapsedMs: number;
  hintsUsed: number;
};

export type CompleteResponse = DayState & {
  type: 'complete';
  /** True when the result was recorded on the daily leaderboard. */
  recorded: boolean;
  /** Archive (non-today) or anonymous play: valid, but not recorded. */
  practice: boolean;
  shareText: string;
};

export type ShareCommentRequest = { dayKey: string };

export type ShareCommentResponse = {
  type: 'share';
  ok: boolean;
  fallbackCopy: boolean;
  shareText: string;
};

export type ErrorResponse = { status: 'error'; message: string };
