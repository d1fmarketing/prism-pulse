import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { cellKey, simulateBoard } from '../../shared/engine';
import type { Orientations, SimulationResult, StagePuzzle } from '../../shared/types';
import { hexOf, letterOf } from '../colors';

type Props = {
  puzzle: StagePuzzle;
  orientations: Orientations;
  locked: boolean;
  hintKey: string | null;
  label: string;
  onRotate: (key: string) => void;
};

type GridPos = { r: number; c: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };
type Live = {
  puzzle: StagePuzzle;
  orientations: Orientations;
  sim: SimulationResult;
  hintKey: string | null;
  side: number;
  focus: GridPos;
  hoverCell: GridPos | null;
  focused: boolean;
  locked: boolean;
};
type Anim = {
  angles: Map<string, number>;
  particles: Particle[];
  lit: Set<string>;
  puzzleRef: StagePuzzle | null;
  wasSolved: boolean;
  shockwave: number;
  reduce: boolean;
};

const isRotatable = (puzzle: StagePuzzle, pos: GridPos | null): boolean => {
  if (!pos) return false;
  const cell = puzzle.cells[pos.r * puzzle.size + pos.c];
  return cell?.kind === 'mirror' || cell?.kind === 'splitter';
};

const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};

const drawGemPolygon = (ctx: CanvasRenderingContext2D, rad: number): void => {
  const outer = rad;
  const bevel = rad * 0.48;
  ctx.beginPath();
  ctx.moveTo(0, -outer);
  ctx.lineTo(bevel, -bevel * 1.45);
  ctx.lineTo(outer, 0);
  ctx.lineTo(bevel, bevel * 1.45);
  ctx.lineTo(0, outer);
  ctx.lineTo(-bevel, bevel * 1.45);
  ctx.lineTo(-outer, 0);
  ctx.lineTo(-bevel, -bevel * 1.45);
  ctx.closePath();
};

const drawBoard = (
  ctx: CanvasRenderingContext2D,
  live: Live,
  anim: Anim,
  t: number,
  dt: number
): void => {
  const { puzzle, sim, side } = live;
  const { size, cells } = puzzle;
  const cs = side / size;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, side, side);
  ctx.globalCompositeOperation = 'source-over';

  if (anim.puzzleRef !== puzzle) {
    anim.puzzleRef = puzzle;
    anim.wasSolved = sim.solved;
    anim.shockwave = 0;
    anim.lit = new Set(sim.targets.filter((tg) => tg.lit).map((tg) => cellKey(tg.r, tg.c)));
  } else if (!anim.wasSolved && sim.solved && !anim.reduce) {
    anim.wasSolved = true;
    anim.shockwave = 1;
  } else {
    anim.wasSolved = sim.solved;
  }

  // Cell backgrounds
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(148,163,184,0.06)' : 'rgba(148,163,184,0.03)';
      roundRect(ctx, c * cs + 2, r * cs + 2, cs - 4, cs - 4, cs * 0.12);
      ctx.fill();
    }
  }

  // Walls
  cells.forEach((cell, i) => {
    if (cell.kind !== 'wall') return;
    const x = (i % size) * cs;
    const y = Math.floor(i / size) * cs;
    ctx.fillStyle = '#1e293b';
    roundRect(ctx, x + 4, y + 4, cs - 8, cs - 8, cs * 0.1);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 6, y + 6, cs - 12, cs - 12);
    ctx.clip();
    ctx.strokeStyle = 'rgba(148,163,184,0.2)';
    for (let k = -cs; k < cs * 2; k += cs * 0.22) {
      ctx.beginPath();
      ctx.moveTo(x + k, y + cs);
      ctx.lineTo(x + k + cs, y);
      ctx.stroke();
    }
    ctx.restore();
  });

  // Beams (additive so overlapping colors visibly mix)
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  sim.segments.forEach((seg, idx) => {
    const x1 = (seg.fromC + 0.5) * cs;
    const y1 = (seg.fromR + 0.5) * cs;
    let x2 = (seg.toC + 0.5) * cs;
    let y2 = (seg.toR + 0.5) * cs;
    if (seg.kind === 'stop' || seg.kind === 'exit') {
      x2 = ((seg.fromC + seg.toC) / 2 + 0.5) * cs;
      y2 = ((seg.fromR + seg.toR) / 2 + 0.5) * cs;
    }
    const color = hexOf(seg.color);
    if (seg.kind === 'jump') {
      ctx.setLineDash([cs * 0.08, cs * 0.12]);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      return;
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = cs * 0.24;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = Math.max(2, cs * 0.065);
    ctx.stroke();
    if (!anim.reduce && seg.kind === 'beam') {
      const p = (t * 0.9 + idx * 0.137) % 1;
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p, cs * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Pieces
  cells.forEach((cell, i) => {
    const r = Math.floor(i / size);
    const c = i % size;
    const cx = (c + 0.5) * cs;
    const cy = (r + 0.5) * cs;
    const key = cellKey(r, c);

    if (cell.kind === 'emitter') {
      const half = cs * 0.3;
      ctx.fillStyle = hexOf(cell.color);
      ctx.shadowColor = hexOf(cell.color);
      ctx.shadowBlur = cs * 0.25;
      roundRect(ctx, cx - half, cy - half, half * 2, half * 2, cs * 0.1);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#020617';
      ctx.font = `800 ${cs * 0.3}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letterOf(cell.color), cx, cy + cs * 0.02);
      const angle = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][cell.dir] ?? 0;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = hexOf(cell.color);
      ctx.beginPath();
      ctx.moveTo(half + cs * 0.14, 0);
      ctx.lineTo(half + cs * 0.02, -cs * 0.09);
      ctx.lineTo(half + cs * 0.02, cs * 0.09);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (cell.kind === 'mirror' || cell.kind === 'splitter') {
      const isSplitter = cell.kind === 'splitter';
      const hovered =
        !live.locked && live.hoverCell?.r === r && live.hoverCell?.c === c;
      ctx.fillStyle = isSplitter ? 'rgba(251,191,36,0.12)' : 'rgba(56,189,248,0.12)';
      ctx.strokeStyle = hovered
        ? isSplitter
          ? 'rgba(253,224,71,0.92)'
          : 'rgba(125,211,252,0.95)'
        : isSplitter
          ? 'rgba(251,191,36,0.55)'
          : 'rgba(125,211,252,0.5)';
      ctx.lineWidth = hovered ? 2 : 1.5;
      roundRect(ctx, c * cs + 5, r * cs + 5, cs - 10, cs - 10, cs * 0.14);
      ctx.fill();
      ctx.stroke();

      // Subtle glass sheen across tile corner
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(c * cs + 6, r * cs + 6, cs - 12, cs - 12, cs * 0.12);
      ctx.clip();
      const sheen = ctx.createLinearGradient(c * cs, r * cs, (c + 1) * cs, (r + 1) * cs);
      sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(c * cs + 5, r * cs + 5, cs - 10, cs - 10);
      ctx.restore();

      if (hovered) {
        ctx.save();
        ctx.strokeStyle = isSplitter ? '#fbbf24' : '#38bdf8';
        ctx.globalAlpha = anim.reduce ? 0.55 : 0.45 + 0.3 * Math.sin(t * 7);
        ctx.lineWidth = 2;
        roundRect(ctx, c * cs + 2, r * cs + 2, cs - 4, cs - 4, cs * 0.17);
        ctx.stroke();
        ctx.restore();
      }

      const target = (live.orientations[key] ?? 0) === 0 ? -Math.PI / 4 : Math.PI / 4;
      let a = anim.angles.get(key) ?? target;
      a = anim.reduce ? target : a + (target - a) * Math.min(1, dt * 18);
      anim.angles.set(key, a);
      const len = cs * 0.34;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.lineCap = 'round';
      ctx.strokeStyle = isSplitter ? '#fde68a' : '#e0f2fe';
      ctx.shadowColor = isSplitter ? '#f59e0b' : '#38bdf8';
      ctx.shadowBlur = cs * 0.2;
      ctx.lineWidth = Math.max(3, cs * 0.08);
      ctx.beginPath();
      if (isSplitter) {
        ctx.moveTo(-len, 0);
        ctx.lineTo(-len * 0.28, 0);
        ctx.moveTo(len * 0.28, 0);
        ctx.lineTo(len, 0);
      } else {
        ctx.moveTo(-len, 0);
        ctx.lineTo(len, 0);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (isSplitter) {
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.moveTo(0, -cs * 0.09);
        ctx.lineTo(cs * 0.09, 0);
        ctx.lineTo(0, cs * 0.09);
        ctx.lineTo(-cs * 0.09, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(2, cs * 0.045), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (cell.kind === 'portal') {
      const spin = anim.reduce ? 0 : t * 2.2;
      const grad = ctx.createRadialGradient(cx, cy, cs * 0.04, cx, cy, cs * 0.4);
      grad.addColorStop(0, 'rgba(192,132,252,0.58)');
      grad.addColorStop(1, 'rgba(192,132,252,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, cs * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d8b4fe';
      ctx.lineWidth = Math.max(2, cs * 0.05);
      ctx.beginPath();
      ctx.arc(cx, cy, cs * 0.28, spin, spin + Math.PI * 1.5);
      ctx.stroke();
      ctx.strokeStyle = '#a78bfa';
      ctx.beginPath();
      ctx.arc(cx, cy, cs * 0.16, -spin, -spin + Math.PI * 1.4);
      ctx.stroke();
      if (!anim.reduce) {
        for (let m = 0; m < 2; m++) {
          const ang = spin * 1.5 + m * Math.PI;
          ctx.fillStyle = '#f3e8ff';
          ctx.beginPath();
          ctx.arc(cx + Math.cos(ang) * cs * 0.28, cy + Math.sin(ang) * cs * 0.28, cs * 0.032, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  });

  // Faceted prismatic gem targets on top
  sim.targets.forEach((tg, n) => {
    const cx = (tg.c + 0.5) * cs;
    const cy = (tg.r + 0.5) * cs;
    const rad = cs * 0.34;
    const color = hexOf(tg.required);
    ctx.save();
    ctx.translate(cx, cy);
    drawGemPolygon(ctx, rad);
    if (tg.lit) {
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = cs * 0.42;
      ctx.fill();
      ctx.shadowBlur = 0;
    } else if (tg.received > 0) {
      ctx.fillStyle = `${hexOf(tg.received)}66`;
      ctx.shadowColor = hexOf(tg.received);
      ctx.shadowBlur = cs * 0.18;
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.fillStyle = 'rgba(15,23,42,0.72)';
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.2, cs * 0.05);
    ctx.stroke();

    // Inner specular facet highlight
    ctx.beginPath();
    ctx.moveTo(0, -rad * 0.85);
    ctx.lineTo(rad * 0.4, -rad * 0.28);
    ctx.lineTo(0, -rad * 0.08);
    ctx.lineTo(-rad * 0.4, -rad * 0.28);
    ctx.closePath();
    ctx.fillStyle = tg.lit ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = tg.lit ? '#020617' : color;
    ctx.font = `800 ${cs * 0.27}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tg.lit ? '✓' : letterOf(tg.required), cx, cy + cs * 0.02);
    if (tg.lit && !anim.reduce) {
      const pulse = (t * 1.2 + n * 0.3) % 1;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 1 - pulse;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, cs * 0.3 + pulse * cs * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });

  // Particle bursts when a target locks in
  const litNow = new Set<string>();
  sim.targets.forEach((tg) => {
    const key = cellKey(tg.r, tg.c);
    if (!tg.lit) return;
    litNow.add(key);
    if (!anim.lit.has(key) && !anim.reduce) {
      for (let k = 0; k < 22; k++) {
        const ang = (Math.PI * 2 * k) / 22 + Math.random() * 0.3;
        const sp = cs * (0.8 + Math.random() * 1.6);
        anim.particles.push({
          x: (tg.c + 0.5) * cs,
          y: (tg.r + 0.5) * cs,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          life: 1,
          color: hexOf(tg.required),
        });
      }
    }
  });
  anim.lit = litNow;
  ctx.globalCompositeOperation = 'lighter';
  anim.particles = anim.particles.filter((p) => p.life > 0);
  anim.particles.forEach((p) => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.96;
    p.vy *= 0.96;
    p.life -= dt * 1.6;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, cs * 0.04, 0, Math.PI * 2);
    ctx.fill();
  });

  // Stage-clear radial shockwave pulse
  if (anim.shockwave > 0 && !anim.reduce) {
    anim.shockwave = Math.max(0, anim.shockwave - dt * 1.35);
    const p = 1 - anim.shockwave;
    ctx.strokeStyle = '#38bdf8';
    ctx.globalAlpha = anim.shockwave * 0.7;
    ctx.lineWidth = Math.max(2, cs * 0.08 * anim.shockwave);
    ctx.beginPath();
    ctx.arc(side / 2, side / 2, p * side * 0.65, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Hint + keyboard focus reticle
  if (live.hintKey) {
    const [hr, hc] = live.hintKey.split(',').map(Number);
    if (hr !== undefined && hc !== undefined) {
      ctx.strokeStyle = '#fbbf24';
      ctx.globalAlpha = anim.reduce ? 0.9 : 0.55 + 0.45 * Math.sin(t * 6);
      ctx.lineWidth = 3;
      roundRect(ctx, hc * cs + 3, hr * cs + 3, cs - 6, cs - 6, cs * 0.16);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  if (live.focused) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    roundRect(ctx, live.focus.c * cs + 1.5, live.focus.r * cs + 1.5, cs - 3, cs - 3, cs * 0.16);
    ctx.stroke();
  }
};

export const LaserCanvas = ({ puzzle, orientations, locked, hintKey, label, onRotate }: Props) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<Live | null>(null);
  const [side, setSide] = useState(320);
  const [focus, setFocus] = useState<GridPos>({ r: 0, c: 0 });
  const [hoverCell, setHoverCell] = useState<GridPos | null>(null);
  const [focused, setFocused] = useState(false);

  const sim = useMemo(() => simulateBoard(puzzle, orientations), [puzzle, orientations]);

  useEffect(() => {
    liveRef.current = { puzzle, orientations, sim, hintKey, side, focus, hoverCell, focused, locked };
  });

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = (): void => {
      const w = wrap.getBoundingClientRect().width;
      setSide(Math.floor(Math.max(180, Math.min(w, 600, window.innerHeight * 0.6))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(side * dpr);
    canvas.height = Math.floor(side * dpr);
  }, [side]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const anim: Anim = {
      angles: new Map(),
      particles: [],
      lit: new Set(),
      puzzleRef: null,
      wasSolved: false,
      shockwave: 0,
      reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
    let raf = 0;
    let last = performance.now();
    const frame = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const live = liveRef.current;
      if (live) drawBoard(ctx, live, anim, now / 1000, dt);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const gridPosFromPointer = (e: PointerEvent<HTMLCanvasElement>): GridPos | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * puzzle.size);
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * puzzle.size);
    if (r < 0 || c < 0 || r >= puzzle.size || c >= puzzle.size) return null;
    return { r, c };
  };

  const activate = (r: number, c: number): void => {
    setFocus({ r, c });
    if (!locked && isRotatable(puzzle, { r, c })) {
      onRotate(cellKey(r, c));
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>): void => {
    const pos = gridPosFromPointer(e);
    if (!pos) return;
    activate(pos.r, pos.c);
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>): void => {
    const pos = gridPosFromPointer(e);
    setHoverCell((prev) =>
      prev?.r === pos?.r && prev?.c === pos?.c ? prev : pos
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLCanvasElement>): void => {
    const max = puzzle.size - 1;
    if (e.key === 'ArrowUp') setFocus((f) => ({ ...f, r: Math.max(0, f.r - 1) }));
    else if (e.key === 'ArrowDown') setFocus((f) => ({ ...f, r: Math.min(max, f.r + 1) }));
    else if (e.key === 'ArrowLeft') setFocus((f) => ({ ...f, c: Math.max(0, f.c - 1) }));
    else if (e.key === 'ArrowRight') setFocus((f) => ({ ...f, c: Math.min(max, f.c + 1) }));
    else if (e.key === 'Enter' || e.key === ' ') activate(focus.r, focus.c);
    else return;
    e.preventDefault();
  };

  const overRotatable = !locked && isRotatable(puzzle, hoverCell);

  return (
    <div ref={wrapRef} className="board-wrap">
      <canvas
        ref={canvasRef}
        className="board"
        style={{ width: side, height: side, cursor: overRotatable ? 'pointer' : 'default' }}
        tabIndex={0}
        role="application"
        aria-roledescription="laser puzzle board"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHoverCell(null)}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </div>
  );
};
