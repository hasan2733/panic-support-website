/**
 * Shared bits for the split calm games (#347): the pentatonic scale
 * and the props every game receives from the CalmGames shell (shared
 * calm-audio engine helpers + session reporting).
 */
import type { GameSessionId } from '../../lib/gameSessions';
import type { CalmGameSessionResult } from '../../lib/calmGames';

/** Gentle C-major pentatonic scale across 3 octaves (Hz). */
export const PENTATONIC_HZ = [
  261.63, 293.66, 329.63, 392.0, 440.0,
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5,
];

export interface CalmGameProps {
  playTone: (
    freq: number,
    duration?: number,
    volume?: number,
    overtone?: boolean,
  ) => void;
  playChord: (freqs: number[], duration?: number) => void;
  onSessionComplete?: (result: CalmGameSessionResult) => void;
  reportGame: (
    game: Exclude<GameSessionId, 'drama'>,
    actions: number,
    roundsCompleted?: number,
  ) => void;
}
