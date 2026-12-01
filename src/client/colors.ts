const HEX: Record<number, string> = {
  1: '#ff3b6b',
  2: '#22f59b',
  4: '#38a8ff',
  3: '#ffd23f',
  5: '#e66bff',
  6: '#22e5ee',
  7: '#ffffff',
};

const LETTERS: Record<number, string> = {
  1: 'R',
  2: 'G',
  4: 'B',
  3: 'Y',
  5: 'M',
  6: 'C',
  7: 'W',
};

const NAMES: Record<number, string> = {
  1: 'red',
  2: 'green',
  4: 'blue',
  3: 'yellow',
  5: 'magenta',
  6: 'cyan',
  7: 'white',
};

const RECIPES: Record<number, string> = {
  3: 'R+G',
  5: 'R+B',
  6: 'G+B',
  7: 'R+G+B',
};

export const hexOf = (mask: number): string => HEX[mask] ?? '#ffffff';
export const letterOf = (mask: number): string => LETTERS[mask] ?? '?';
export const nameOf = (mask: number): string => NAMES[mask] ?? 'light';
export const recipeOf = (mask: number): string | null => RECIPES[mask] ?? null;
