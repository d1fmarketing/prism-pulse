import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { HIST_LABELS } from '../../shared/api';
import type { DayState } from '../../shared/api';
import {
  getDayNumber,
  getMsUntilNextUtcDay,
  getPercentile,
  getRankTier,
  getUtcDayKey,
  shiftDayKey,
} from '../../shared/daily';

type DialogProps = {
  open: boolean;
  onClose: () => void;
  titleId: string;
  toast?: string;
  children: ReactNode;
};

/** Native modal <dialog>: browser provides focus handling, inert page, Esc and top layer. */
export const Dialog = ({ open, onClose, titleId, toast, children }: DialogProps) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'any');
    if (open && !dialog.open) {
      dialog.querySelector('[data-autofocus]')?.setAttribute('autofocus', '');
      dialog.showModal();
      dialog.scrollTop = 0;
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    // Safari fallback for light dismiss: press and release both outside the dialog box.
    const outside = (e: PointerEvent): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const down = (e: PointerEvent): void => {
      pressedOutside = outside(e);
    };
    const up = (e: PointerEvent): void => {
      if (pressedOutside && outside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', down);
    dialog.addEventListener('pointerup', up);
    return () => {
      dialog.removeEventListener('pointerdown', down);
      dialog.removeEventListener('pointerup', up);
    };
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose}>
      {children}
      {toast ? (
        <div className="toast" role="status">
          <div>{toast}</div>
        </div>
      ) : null}
    </dialog>
  );
};

const useCountdown = (): string => {
  const [ms, setMs] = useState(getMsUntilNextUtcDay());
  useEffect(() => {
    const id = window.setInterval(() => setMs(getMsUntilNextUtcDay()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const total = Math.floor(ms / 1000);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
};

export const Countdown = () => <span>{useCountdown()}</span>;

type HowToProps = { open: boolean; onClose: () => void };

export const HowToDialog = ({ open, onClose }: HowToProps) => (
  <Dialog open={open} onClose={onClose} titleId="howto-title">
    <div className="dialog-body">
      <h1 id="howto-title">How to play</h1>
      <p>
        Tap or click a mirror to rotate it (<kbd>/</kbd> ↔ <kbd>\</kbd>). Light every crystal with
        exactly the color it asks for. Each rotation is a move: fewer moves beat par.
      </p>
      <h2>Pieces</h2>
      <ul>
        <li><strong>Emitters</strong> fire red, green or blue light.</li>
        <li><strong>Mirrors</strong> bounce light 90°.</li>
        <li><strong>Splitters</strong> (gold) let light through <em>and</em> bounce a copy.</li>
        <li><strong>Portals</strong> (purple) teleport a beam to its twin, same direction.</li>
        <li><strong>Walls</strong> block light. Crystals let light pass through.</li>
      </ul>
      <h2>Mixing light</h2>
      <ul>
        <li>Red + Green = <strong>Yellow (Y)</strong></li>
        <li>Red + Blue = <strong>Magenta (M)</strong></li>
        <li>Green + Blue = <strong>Cyan (C)</strong></li>
        <li>Red + Green + Blue = <strong>White (W)</strong></li>
      </ul>
      <p>A crystal only locks when its color matches exactly. Letters show the needed color.</p>
      <h2>Keyboard</h2>
      <p>Arrow keys move the cursor, Enter or Space rotates, Z undoes, H gives a hint.</p>
      <button type="button" className="btn btn-primary" data-autofocus onClick={onClose}>
        Got it
      </button>
    </div>
  </Dialog>
);

type ArchiveProps = {
  open: boolean;
  onClose: () => void;
  currentDay: string;
  onPick: (dayKey: string) => void;
};

export const ArchiveDialog = ({ open, onClose, currentDay, onPick }: ArchiveProps) => {
  const today = getUtcDayKey();
  const days = Array.from({ length: 14 }, (_, i) => shiftDayKey(today, -i)).filter(
    (d) => getDayNumber(d) >= 1
  );
  return (
    <Dialog open={open} onClose={onClose} titleId="archive-title">
      <div className="dialog-body">
        <h1 id="archive-title">Past puzzles</h1>
        <p>Replay earlier days for practice. Only today&apos;s puzzle counts for the leaderboard and streak.</p>
        <ul className="board-list">
          {days.map((d, i) => (
            <li key={d} data-me={d === currentDay}>
              <span>#{getDayNumber(d)}</span>
              <span>{i === 0 ? 'Today' : d}</span>
              <button
                type="button"
                className="btn"
                data-autofocus={i === 0 ? true : undefined}
                onClick={() => onPick(d)}
              >
                {d === currentDay ? 'Playing' : 'Play'}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
};

type VictoryProps = {
  open: boolean;
  onClose: () => void;
  state: DayState;
  stageNames: string[];
  stagePars: number[];
  shareText: string;
  practice: boolean;
  recorded: boolean;
  local: boolean;
  toast: string;
  onShare: () => void;
  onCopy: () => void;
  onArchive: () => void;
};

export const VictoryDialog = ({
  open,
  onClose,
  state,
  stageNames,
  stagePars,
  shareText,
  practice,
  recorded,
  local,
  toast,
  onShare,
  onCopy,
  onArchive,
}: VictoryProps) => {
  const [lbTab, setLbTab] = useState<'today' | 'streaks'>('today');
  const todayTabRef = useRef<HTMLButtonElement>(null);
  const streaksTabRef = useRef<HTMLButtonElement>(null);

  const result = state.result;
  const par = stagePars.reduce((a, b) => a + b, 0);
  const total = result?.totalMoves ?? 0;
  const tier = result ? getRankTier(total, par, result.hintsUsed) : null;
  const pct = getPercentile(state.playerRank, state.community.solvers);
  const mine = Math.max(0, Math.min(4, total - par <= 0 ? 0 : total - par <= 2 ? 1 : total - par <= 5 ? 2 : total - par <= 10 ? 3 : 4));
  const maxCount = Math.max(1, ...state.community.histogram);

  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next =
        e.key === 'Home'
          ? 'today'
          : e.key === 'End'
            ? 'streaks'
            : lbTab === 'today'
              ? 'streaks'
              : 'today';
      setLbTab(next);
      (next === 'today' ? todayTabRef.current : streaksTabRef.current)?.focus();
    }
  };

  return (
    <Dialog open={open} onClose={onClose} titleId="victory-title" toast={toast}>
      <div className="dialog-body">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
          <h1 id="victory-title" tabIndex={-1} data-autofocus>Prism Pulse #{state.dayNumber} cleared ⚡</h1>
          <div className="user-pill">
            {state.snoovatarUrl ? (
              <img src={state.snoovatarUrl} alt="" className="avatar" width={26} height={26} />
            ) : (
              <span className="avatar-fallback" aria-hidden="true">⚡</span>
            )}
            <span>{local ? 'local preview' : `u/${state.username}`}</span>
          </div>
        </div>

        {tier || state.playerRank !== null || pct !== null ? (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {tier ? (
              <span className="medal-pill">
                <span aria-hidden="true">{tier.emoji}</span>
                <span>{tier.title}</span>
              </span>
            ) : null}
            {state.playerRank !== null ? (
              <span className="chip">Rank #{state.playerRank}</span>
            ) : null}
            {pct !== null ? (
              <span className="chip">Top {pct}%</span>
            ) : null}
          </div>
        ) : null}

        {result ? (
          <p style={{ margin: 0 }}>
            <strong>{total}</strong> moves (par {par}) · {Math.round(result.elapsedMs / 1000)}s
            {result.hintsUsed > 0 ? ` · ${result.hintsUsed} hint${result.hintsUsed === 1 ? '' : 's'}` : ''}
            {state.streak > 0 ? ` · 🔥 ${state.streak}-day streak` : ''}
          </p>
        ) : null}
        {practice ? <p style={{ margin: 0 }}>Practice run: archive puzzles don&apos;t count toward the leaderboard or streak.</p> : null}
        {!practice && !recorded ? <p style={{ margin: 0 }}>Your first result for today is already on the board.</p> : null}
        {local ? <p style={{ margin: 0 }}>Local preview: community numbers below are sample data.</p> : null}

        <h2>Your stages</h2>
        <ul>
          {stageNames.map((name, i) => (
            <li key={name}>
              {name}: {result?.stageMoves[i] ?? '–'} moves (par {stagePars[i] ?? '–'})
            </li>
          ))}
        </ul>

        <h2>How everyone did · {state.community.solvers} solved</h2>
        <div>
          {HIST_LABELS.map((label, i) => (
            <div className="bar-row" key={label} data-mine={i === mine && !!result}>
              <span>{label}</span>
              <span className="bar-track" aria-hidden="true">
                <span
                  className="bar-fill"
                  style={{ display: 'block', width: `${((state.community.histogram[i] ?? 0) / maxCount) * 100}%` }}
                />
              </span>
              <span>{state.community.histogram[i] ?? 0}</span>
            </div>
          ))}
        </div>

        <div>
          <div
            role="tablist"
            aria-label="Leaderboards"
            className="lb-tabs"
            onKeyDown={onTabKeyDown}
          >
            <button
              ref={todayTabRef}
              type="button"
              role="tab"
              id="lb-tab-today"
              aria-selected={lbTab === 'today'}
              tabIndex={lbTab === 'today' ? 0 : -1}
              onClick={() => setLbTab('today')}
            >
              Today&apos;s Top
            </button>
            <button
              ref={streaksTabRef}
              type="button"
              role="tab"
              id="lb-tab-streaks"
              aria-selected={lbTab === 'streaks'}
              tabIndex={lbTab === 'streaks' ? 0 : -1}
              onClick={() => setLbTab('streaks')}
            >
              Streak Legends 🔥
            </button>
          </div>

          <div
            role="tabpanel"
            aria-labelledby="lb-tab-today"
            hidden={lbTab !== 'today'}
            tabIndex={state.leaderboard.length === 0 && lbTab === 'today' ? 0 : undefined}
          >
            <div className="panel-inner">
              {state.leaderboard.length === 0 ? (
                <p style={{ margin: 0 }}>Be the first on the board!</p>
              ) : (
                <ol className="board-list">
                  {state.leaderboard.map((e) => (
                    <li key={`${e.rank}-${e.username}`} data-me={e.username === state.username}>
                      <span>{e.rank}</span>
                      <span>{e.username.includes('local') ? e.username : `u/${e.username}`}</span>
                      <span>
                        {e.totalMoves} moves · {Math.round(e.elapsedMs / 1000)}s
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>

          <div
            role="tabpanel"
            aria-labelledby="lb-tab-streaks"
            hidden={lbTab !== 'streaks'}
            tabIndex={state.streakLeaderboard.length === 0 && lbTab === 'streaks' ? 0 : undefined}
          >
            <div className="panel-inner">
              {state.streakLeaderboard.length === 0 ? (
                <p style={{ margin: 0 }}>Play daily to claim the first streak legend spot!</p>
              ) : (
                <ol className="board-list">
                  {state.streakLeaderboard.map((e) => (
                    <li key={`${e.rank}-${e.username}`} data-me={e.username === state.username}>
                      <span>{e.rank}</span>
                      <span>{e.username.includes('local') ? e.username : `u/${e.username}`}</span>
                      <span>
                        🔥 {e.streak}d · {e.totalSolved} solved
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>

        <p style={{ margin: 0 }}>
          Next puzzle in <strong><Countdown /></strong>
        </p>
        <pre style={{ margin: 0, padding: '0.6rem', borderRadius: 10, background: 'rgb(148 163 184 / 0.1)', whiteSpace: 'pre-wrap', fontSize: '0.84rem' }}>
          {shareText}
        </pre>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={onShare}>
            Post to comments
          </button>
          <button type="button" className="btn" onClick={onCopy}>
            Copy result
          </button>
          <button type="button" className="btn" onClick={onArchive}>
            Past puzzles
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
};
