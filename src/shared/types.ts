/** Directions: 0 = North, 1 = East, 2 = South, 3 = West. */
export type Dir = 0 | 1 | 2 | 3;
/** Mirror/splitter orientation: 0 = "/", 1 = "\\". */
export type Orientation = 0 | 1;

/** Color bitmask: 1 = red, 2 = green, 4 = blue (OR-ed together to mix). */
export type Cell =
  | { kind: 'empty' }
  | { kind: 'wall' }
  | { kind: 'emitter'; dir: Dir; color: number }
  | { kind: 'target'; color: number }
  | { kind: 'mirror' }
  | { kind: 'splitter' }
  | { kind: 'portal' };

/** Keys are "row,col" of each rotatable cell (mirror or splitter). */
export type Orientations = Record<string, Orientation>;

export type StagePuzzle = {
  name: string;
  size: number;
  cells: Cell[];
  initial: Orientations;
  solution: Orientations;
  par: number;
};

export type DailyPack = {
  dayKey: string;
  dayNumber: number;
  stages: StagePuzzle[];
};

export type SegmentKind = 'beam' | 'jump' | 'stop' | 'exit';

export type Segment = {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  color: number;
  kind: SegmentKind;
};

export type TargetState = {
  r: number;
  c: number;
  required: number;
  received: number;
  lit: boolean;
};

export type SimulationResult = {
  segments: Segment[];
  cellColors: number[];
  targets: TargetState[];
  litCount: number;
  solved: boolean;
};
