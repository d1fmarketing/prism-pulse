import './index.css';

import { useEffect, useState } from 'react';
import { requestExpandedMode } from '@devvit/web/client';
import { generateDailyPack, getUtcDayKey } from '../shared/daily';
import { simulateBoard } from '../shared/engine';
import type { StagePuzzle } from '../shared/types';
import { fetchInit } from './api';
import type { InitResult } from './api';
import { Countdown } from './components/Modals';
import { hexOf, letterOf } from './colors';

const CELL = 40;

/** Decorative, unsolved preview of today's first stage. */
const Preview = ({ puzzle }: { puzzle: StagePuzzle }) => {
  const sim = simulateBoard(puzzle, puzzle.initial);
  const n = puzzle.size;
  const c = (v: number): number => (v + 0.5) * CELL;
  return (
    <svg
      viewBox={`0 0 ${n * CELL} ${n * CELL}`}
      aria-hidden="true"
      style={{
        width: 'min(44vw, 176px)',
        height: 'auto',
        borderRadius: 14,
        background: 'rgb(2 6 23 / 0.75)',
        border: '1px solid var(--edge)',
        flex: 'none',
      }}
    >
      {puzzle.cells.map((cell, i) => {
        const r = Math.floor(i / n);
        const col = i % n;
        const x = c(col);
        const y = c(r);
        if (cell.kind === 'wall')
          return <rect key={i} x={x - 15} y={y - 15} width={30} height={30} rx={5} fill="#1e293b" stroke="rgb(148 163 184 / 0.4)" />;
        if (cell.kind === 'emitter')
          return (
            <g key={i}>
              <rect x={x - 12} y={y - 12} width={24} height={24} rx={5} fill={hexOf(cell.color)} />
              <text x={x} y={y + 4} textAnchor="middle" fontSize="12" fontWeight="800" fill="#020617">{letterOf(cell.color)}</text>
            </g>
          );
        if (cell.kind === 'target')
          return (
            <g key={i}>
              <rect x={x - 10} y={y - 10} width={20} height={20} rx={3} transform={`rotate(45 ${x} ${y})`} fill="none" stroke={hexOf(cell.color)} strokeWidth={2.5} />
              <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill={hexOf(cell.color)}>{letterOf(cell.color)}</text>
            </g>
          );
        if (cell.kind === 'portal')
          return (
            <circle key={i} cx={x} cy={y} r={10} fill="none" stroke="#c084fc" strokeWidth={2.5} strokeDasharray="6 3" />
          );
        if (cell.kind === 'mirror' || cell.kind === 'splitter') {
          const slash = (puzzle.initial[`${r},${col}`] ?? 0) === 0;
          return (
            <line
              key={i}
              x1={x - 13}
              y1={slash ? y + 13 : y - 13}
              x2={x + 13}
              y2={slash ? y - 13 : y + 13}
              stroke={cell.kind === 'splitter' ? '#fde68a' : '#e0f2fe'}
              strokeWidth={4}
              strokeLinecap="round"
            />
          );
        }
        return null;
      })}
      {sim.segments
        .filter((s) => s.kind !== 'jump')
        .map((s, i) => {
          const x2 = s.kind === 'beam' ? c(s.toC) : ((s.fromC + s.toC) / 2 + 0.5) * CELL;
          const y2 = s.kind === 'beam' ? c(s.toR) : ((s.fromR + s.toR) / 2 + 0.5) * CELL;
          return (
            <line
              key={i}
              x1={c(s.fromC)}
              y1={c(s.fromR)}
              x2={x2}
              y2={y2}
              stroke={hexOf(s.color)}
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray="8 4"
              style={{ animation: 'beam-flow 0.9s linear infinite', filter: `drop-shadow(0 0 4px ${hexOf(s.color)})` }}
            />
          );
        })}
    </svg>
  );
};

export const SplashApp = () => {
  const dayKey = getUtcDayKey();
  const pack = generateDailyPack(dayKey);
  const [init, setInit] = useState<InitResult | null>(null);
  const first = pack.stages[0];
  const par = pack.stages.reduce((a, s) => a + s.par, 0);

  useEffect(() => {
    let cancelled = false;
    void fetchInit(dayKey).then((res) => {
      if (!cancelled) setInit(res);
    });
    return () => {
      cancelled = true;
    };
  }, [dayKey]);

  const solved = init?.state.result != null;
  const streak = init?.state.streak ?? 0;
  const solvers = init?.state.community.solvers ?? 0;

  return (
    <main className="splash-shell">
      <section className="splash-card">
        {first ? <Preview puzzle={first} /> : null}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', alignItems: 'flex-start', maxWidth: '17rem' }}>
          <h1 className="splash-title">
            Prism Pulse <span style={{ color: '#38bdf8' }}>#{pack.dayNumber}</span>
          </h1>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.9rem', lineHeight: 1.4 }}>
            Aim mirrors, split and mix RGB light, and ignite every crystal. Three new stages daily.
          </p>
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            <span className="chip">Par {par}</span>
            {solvers > 0 ? <span className="chip">{solvers} solved</span> : null}
            {streak > 0 ? <span className="chip">🔥 {streak}-day streak</span> : null}
            <span className="chip">Next in <Countdown /></span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
          >
            {solved ? 'View results 🏆' : 'Play today’s puzzle ⚡'}
          </button>
        </div>
      </section>
    </main>
  );
};
