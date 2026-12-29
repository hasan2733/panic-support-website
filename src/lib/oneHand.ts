export const ONE_HAND_STORAGE_KEY = 'psw_one_hand';
export type OneHandSide = 'left' | 'right';

export function readOneHandSide(): OneHandSide {
  try {
    return localStorage.getItem(ONE_HAND_STORAGE_KEY) === 'left'
      ? 'left'
      : 'right';
  } catch {
    return 'right';
  }
}
