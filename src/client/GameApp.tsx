import './index.css';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { showToast } from '@devvit/web/client';
import {
  STAGE_COUNT,
  formatShareText,
  generateDailyPack,
  getUtcDayKey,
} from '../shared/daily';
import { getHintCell, hamming, simulateBoard, toggleOrientation } from '../shared/engine';
import type { CompleteResponse, DayState } from '../shared/api';
import type { DailyPack, Orientations } from '../shared/types';
import { fetchInit, postComplete, postShare } from './api';
import type { InitResult, Mode } from './api';
import { isMuted, playDailyVictory, playRotate, playStageClear, playTargetLit, setMuted } from './audio';
import { ArchiveDialog, HowToDialog, VictoryDialog } from './components/Modals';
import { LaserCanvas } from './components/LaserCanvas';
import { hexOf, letterOf, nameOf, recipeOf } from './colors';

type GameState = {
  stage: number;
  orients: Orientations[];
  moves: number[];
  history: string[][];
  done: boolean[];
  finals: Orientations[];
  hints: number;
};

type Action =
  | { type: 'rotate'; key: string }
  | { type: 'undo' }
  | { type: 'restart' }
  | { type: 'goto'; stage: number }
  | { type: 'hint' };

const initGame = (pack: DailyPack): GameState => ({
  stage: 0,
  orients: pack.stages.map((s) => ({ ...s.initial })),
  moves: pack.stages.map(() => 0),
  history: pack.stages.map(() => []),
  done: pack.stages.map(() => false),
  finals: pack.stages.map(() => ({})),
  hints: 0,
});

const makeReducer =
  (pack: DailyPack) =>
  (state: GameState, action: Action): GameState => {
    const puzzle = pack.stages[state.stage];
    if (!puzzle) return state;
    if (action.type === 'goto') {
      return { ...state, stage: Math.max(0, Math.min(STAGE_COUNT - 1, action.stage)) };
    }
    if (action.type === 'hint') return { ...state, hints: state.hints + 1 };
    if (state.done[state.stage]) return state;

    const current = state.orients[state.stage] ?? {};
    const stageHistory = state.history[state.stage] ?? [];
    let next: Orientations;
    let nextHistory: string[];
    let spent = 0;

    if (action.type === 'rotate') {
      next = { ...current, [action.key]: toggleOrientation(current[action.key] ?? 0) };
      nextHistory = [...stageHistory, action.key];
      spent = 1;
    } else if (action.type === 'undo') {
      const lastKey = stageHistory[stageHistory.length - 1];
      if (!lastKey) return state;
      next = { ...current, [lastKey]: toggleOrientation(current[lastKey] ?? 0) };
      nextHistory = stageHistory.slice(0, -1);
      spent = 1;
    } else {
      next = { ...puzzle.initial };
      nextHistory = [];
      spent = hamming(current, puzzle.initial);
    }

    const orients = state.orients.map((o, i) => (i === state.stage ? next : o));
    const moves = state.moves.map((m, i) => (i === state.stage ? m + spent : m));
    const history = state.history.map((h, i) => (i === state.stage ? nextHistory : h));
    const solved = simulateBoard(puzzle, next).solved;
    return {
      ...state,
      orients,
      moves,
      history,
      done: solved ? state.done.map((d, i) => (i === state.stage ? true : d)) : state.done,
      finals: solved ? state.finals.map((f, i) => (i === state.stage ? next : f)) : state.finals,
    };
  };

const notifyBase = (mode: Mode, text: string, setToast: (t: string) => void): void => {
  if (mode === 'reddit') {
    try {
      showToast(text);
      return;
    } catch {
      // fall back to in-app toast
    }
  }
  setToast(text);
};

type DialogName = 'victory' | 'howto' | 'archive' | null;
const EMPTY_ORIENTATIONS: Orientations = {};

const initialDialog = (init: InitResult, dayKey: string): DialogName =>
  init.state.result && dayKey === getUtcDayKey() ? 'victory' : null;

type GameProps = {
  dayKey: string;
  init: InitResult;
  onPickDay: (dayKey: string) => void;
};

const Game = ({ dayKey, init, onPickDay }: GameProps) => {
  const pack = useMemo(() => generateDailyPack(dayKey), [dayKey]);
  const reducer = useMemo(() => makeReducer(pack), [pack]);
  const [game, dispatch] = useReducer(reducer, pack, initGame);
  const [dayState, setDayState] = useState<DayState>(init.state);
  const [dialog, setDialog] = useState<DialogName>(() => initialDialog(init, dayKey));
  const [hintKey, setHintKey] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [muted, setMutedState] = useState(isMuted());
  const [flags, setFlags] = useState({ practice: dayKey !== getUtcDayKey(), recorded: false });
  const [shareText, setShareText] = useState(() =>
    init.state.result && dayKey === getUtcDayKey()
      ? formatShareText({
          dayNumber: init.state.dayNumber,
          stageMoves: init.state.result.stageMoves,
          stagePars: generateDailyPack(dayKey).stages.map((s) => s.par),
          hintsUsed: init.state.result.hintsUsed,
          streak: init.state.streak,
          elapsedMs: init.state.result.elapsedMs,
          rank: init.state.playerRank,
          solvers: init.state.community.solvers,
        })
      : ''
  );
  const [startedAt] = useState(() => Date.now());
  const submitted = useRef(false);

  const stagePars = useMemo(() => pack.stages.map((s) => s.par), [pack]);
  const stageNames = useMemo(() => pack.stages.map((s) => s.name), [pack]);
  const puzzle = pack.stages[game.stage] ?? pack.stages[0];
  const orientations = game.orients[game.stage] ?? EMPTY_ORIENTATIONS;
  const stageHistory = game.history[game.stage] ?? [];
  const sim = useMemo(
    () => (puzzle ? simulateBoard(puzzle, orientations) : null),
    [puzzle, orientations]
  );
  const notify = useCallback(
    (text: string) => notifyBase(init.mode, text, setToast),
    [init.mode]
  );

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const lit = sim?.litCount ?? 0;
  const total = sim?.targets.length ?? 0;
  const moves = game.moves[game.stage] ?? 0;
  const stageDone = game.done[game.stage] ?? false;
  const allDone = game.done.every(Boolean);
  const prevLit = useRef(0);

  useEffect(() => {
    if (lit > prevLit.current) playTargetLit(lit - 1);
    prevLit.current = lit;
  }, [lit]);

  useEffect(() => {
    if (stageDone) playStageClear();
  }, [stageDone, game.stage]);

  useEffect(() => {
    if (!allDone || submitted.current) return;
    submitted.current = true;
    playDailyVictory();
    const finish = async (): Promise<void> => {
      const elapsedMs = Math.min(999_999, Date.now() - startedAt);
      const res: CompleteResponse | null = await postComplete(init.mode, {
        dayKey,
        orientations: game.finals,
        stageMoves: game.moves,
        elapsedMs,
        hintsUsed: game.hints,
      });
      if (res) {
        setDayState(res);
        setShareText(res.shareText);
        setFlags({ practice: res.practice, recorded: res.recorded });
      } else {
        const totalMoves = game.moves.reduce((a, b) => a + b, 0);
        const par = stagePars.reduce((a, b) => a + b, 0);
        setDayState((s) => ({
          ...s,
          result: { dayKey, stageMoves: game.moves, totalMoves, par, elapsedMs, hintsUsed: game.hints },
        }));
        setShareText(
          formatShareText({
            dayNumber: pack.dayNumber,
            stageMoves: game.moves,
            stagePars,
            hintsUsed: game.hints,
            streak: dayState.streak,
            elapsedMs,
            rank: dayState.playerRank,
            solvers: dayState.community.solvers,
          })
        );
        setFlags({ practice: true, recorded: false });
        notify('Could not save your result online, but you solved it!');
      }
      // Let the final beams & shockwave play before opening the victory modal.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 900));
      setDialog('victory');
    };
    void finish();
  }, [allDone, dayKey, game, init.mode, notify, pack.dayNumber, stagePars, dayState.streak, dayState.playerRank, dayState.community.solvers, startedAt]);

  const onRotate = useCallback((key: string) => {
    playRotate();
    setHintKey(null);
    dispatch({ type: 'rotate', key });
  }, []);

  const onUndo = useCallback((): void => {
    if (stageDone || stageHistory.length === 0) return;
    playRotate();
    setHintKey(null);
    dispatch({ type: 'undo' });
  }, [stageDone, stageHistory.length]);

  const onHint = useCallback((): void => {
    if (!puzzle || stageDone) return;
    const key = getHintCell(puzzle, orientations);
    if (!key) return;
    setHintKey(key);
    dispatch({ type: 'hint' });
    notify('Hint: the highlighted piece is pointing the wrong way.');
  }, [notify, orientations, puzzle, stageDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (dialog || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'h' || e.key === 'H') onHint();
      else if (e.key === 'z' || e.key === 'Z') onUndo();
      else if (
        e.key === 'Enter' &&
        stageDone &&
        !allDone &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault();
        setHintKey(null);
        dispatch({ type: 'goto', stage: game.stage + 1 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [allDone, dialog, game.stage, onHint, onUndo, stageDone]);

  const copyResult = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(shareText);
      notify('Result copied to clipboard');
    } catch {
      notify('Could not copy — select the text and copy it manually.');
    }
  };

  const shareToComments = async (): Promise<void> => {
    const res = await postShare(init.mode, dayKey, shareText);
    if (res.ok) {
      notify('Posted to the comments!');
    } else {
      await copyResult();
    }
  };

  const announce = stageDone
    ? `Stage ${game.stage + 1} cleared in ${moves} moves.`
    : `Stage ${game.stage + 1}: ${lit} of ${total} crystals lit, ${moves} moves.`;

  const canGo = (i: number): boolean => i === 0 || game.done[i - 1] === true;

  if (!puzzle) return null;
  const allTargets = sim?.targets ?? [];
  const legend = Array.from(new Set(allTargets.map((t) => t.required)));

  return (
    <div className="app">
      <header style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <h1 className="app-title">
              Prism Pulse <span style={{ color: '#38bdf8' }}>#{pack.dayNumber}</span>
            </h1>
            {dayState.username ? (
              <span className="user-pill">
                {dayState.snoovatarUrl ? (
                  <img src={dayState.snoovatarUrl} alt="" className="avatar" width={26} height={26} />
                ) : (
                  <span className="avatar-fallback" aria-hidden="true">⚡</span>
                )}
                <span>{init.mode === 'local' ? 'Local preview' : `u/${dayState.username}`}</span>
              </span>
            ) : null}
          </div>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.82rem' }}>
            {dayKey === getUtcDayKey() ? 'Today’s puzzle' : `Practice · ${dayKey}`}
            {dayState.streak > 0 ? ` · 🔥 ${dayState.streak}-day streak` : ''}
          </p>
        </div>
        <nav aria-label="Game menu" style={{ display: 'flex', gap: '0.35rem' }}>
          <button type="button" className="btn btn-icon" aria-label="How to play" onClick={() => setDialog('howto')}>?</button>
          <button type="button" className="btn btn-icon" aria-label="Past puzzles" onClick={() => setDialog('archive')}>📅</button>
          <button
            type="button"
            className="btn btn-icon"
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            aria-pressed={muted}
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {dayState.result ? (
            <button type="button" className="btn btn-icon" aria-label="Show results" onClick={() => setDialog('victory')}>🏆</button>
          ) : null}
        </nav>
      </header>

      <main style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.65rem', width: '100%' }}>
        <nav aria-label="Stages" style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          {pack.stages.map((s, i) => (
            <button
              key={s.name}
              type="button"
              className="stage-tab"
              aria-current={i === game.stage ? 'step' : undefined}
              disabled={!canGo(i)}
              onClick={() => {
                setHintKey(null);
                dispatch({ type: 'goto', stage: i });
              }}
            >
              {game.done[i] ? '✓ ' : ''}{i + 1}. {s.name}
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <span className="chip">Moves <strong style={{ color: 'var(--text)' }}>{moves}</strong> / par {puzzle.par}</span>
          <span className="chip">Crystals <strong style={{ color: 'var(--text)' }}>{lit}/{total}</strong></span>
          {game.hints > 0 ? <span className="chip">Hints {game.hints}</span> : null}
        </div>

        {game.stage === 0 && moves === 0 && !stageDone ? (
          <div className="onboarding-hint" role="note">
            <span>Tap any glowing mirror to steer light into the crystal · Mix R+G=Y, R+B=M, G+B=C</span>
          </div>
        ) : null}

        <LaserCanvas
          puzzle={puzzle}
          orientations={orientations}
          locked={stageDone}
          hintKey={hintKey}
          label={`Stage ${game.stage + 1}, ${puzzle.name}. ${puzzle.size} by ${puzzle.size} board. Arrow keys move, Enter or Space rotates the piece under the cursor.`}
          onRotate={onRotate}
        />

        {stageDone && !allDone ? (
          <div className="stage-clear-banner" role="status">
            <span>
              ✨ Stage cleared in <strong>{moves}</strong> moves (par {puzzle.par})!
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setHintKey(null);
                dispatch({ type: 'goto', stage: game.stage + 1 });
              }}
            >
              Next stage →
            </button>
          </div>
        ) : null}

        <ul aria-label="Crystal colors needed" style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'center', listStyle: 'none', margin: 0, padding: 0 }}>
          {legend.map((mask) => {
            const recipe = recipeOf(mask);
            const isColorLit = allTargets
              .filter((t) => t.required === mask)
              .every((t) => t.lit);
            return (
              <li key={mask} className="chip" data-lit={isColorLit ? 'true' : undefined}>
                <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: hexOf(mask), display: 'inline-block' }} />
                {letterOf(mask)} = {nameOf(mask)}
                {recipe ? ` (${recipe})` : ''}
                {isColorLit ? ' ✓' : ''}
              </li>
            );
          })}
        </ul>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn" disabled={stageDone || stageHistory.length === 0} onClick={onUndo}>
            ↶ Undo (Z)
          </button>
          <button type="button" className="btn" disabled={stageDone} onClick={onHint}>
            💡 Hint (H)
          </button>
          <button
            type="button"
            className="btn"
            disabled={stageDone}
            onClick={() => {
              setHintKey(null);
              dispatch({ type: 'restart' });
            }}
          >
            ↺ Restart
          </button>
          {allDone ? (
            <button type="button" className="btn btn-primary" onClick={() => setDialog('victory')}>
              See results 🏆
            </button>
          ) : null}
        </div>
      </main>

      <div aria-live="polite" className="visually-hidden">{announce}</div>
      {toast && !dialog ? (
        <div className="toast" role="status">
          <div>{toast}</div>
        </div>
      ) : null}

      <HowToDialog open={dialog === 'howto'} onClose={() => setDialog((d) => (d === 'howto' ? null : d))} />
      <ArchiveDialog
        open={dialog === 'archive'}
        currentDay={dayKey}
        onClose={() => setDialog((d) => (d === 'archive' ? null : d))}
        onPick={(d) => {
          setDialog(null);
          onPickDay(d);
        }}
      />
      <VictoryDialog
        open={dialog === 'victory'}
        onClose={() => setDialog((d) => (d === 'victory' ? null : d))}
        state={dayState}
        stageNames={stageNames}
        stagePars={stagePars}
        shareText={shareText}
        practice={flags.practice}
        recorded={flags.recorded}
        local={init.mode === 'local'}
        toast={toast}
        onShare={() => void shareToComments()}
        onCopy={() => void copyResult()}
        onArchive={() => setDialog('archive')}
      />
    </div>
  );
};

export const GameApp = () => {
  const [dayKey, setDayKey] = useState(getUtcDayKey());
  const [loaded, setLoaded] = useState<{ dayKey: string; init: InitResult } | null>(null);
  const init = loaded?.dayKey === dayKey ? loaded.init : null;

  useEffect(() => {
    let cancelled = false;
    void fetchInit(dayKey).then((res) => {
      if (!cancelled) setLoaded({ dayKey, init: res });
    });
    return () => {
      cancelled = true;
    };
  }, [dayKey]);

  if (!init) {
    return (
      <main className="app">
        <p role="status" style={{ color: 'var(--muted)' }}>Loading today’s puzzle…</p>
      </main>
    );
  }
  return <Game key={dayKey} dayKey={dayKey} init={init} onPickDay={setDayKey} />;
};
