// Phase 2 report engine — data model matching research brief schema.
// Missing = null, never zero. Raw answers stored; scores reproducible.
export type EgoState = 'CP' | 'NP' | 'A' | 'FC' | 'AC';
export type TimeMode = 'withdrawal' | 'rituals' | 'pastimes' | 'activities' | 'games' | 'intimacy';
export const EGO_STATES: EgoState[] = ['CP', 'NP', 'A', 'FC', 'AC'];
export const TIME_MODES: TimeMode[] = ['withdrawal', 'rituals', 'pastimes', 'activities', 'games', 'intimacy'];

export interface EgogramAnswer { questionId: string; state: EgoState; value: number | null } // 0-4, null = didn't come up
export interface PanicEpisode {
  /** Canonical episode id when known (e.g. deterministic `checkin_YYYY-MM-DD`). */
  id?: string;
  /** Check-in day this episode is linked to, when known. */
  linkedCheckinDate?: string;
  source?: 'checkin' | 'tracker';
  /** User's own classification; 'no'/'unsure' are never counted as panic. */
  classification?: 'yes' | 'no' | 'unsure';
  place?: string; sensation?: string; fearedThought?: string;
  peak: number; durationMin?: number; beliefBefore?: number; beliefAfter?: number;
  safetyBehaviour?: string; outcome?: string; whatHelped?: string; avoided?: string;
}
export interface DailyCheckin {
  schemaVersion: 1;
  date: string; // YYYY-MM-DD local
  timezone: string;
  sleepHours: number | null;
  sleepQuality: number | null; // 0-10
  mood: number | null; // 0-10
  anxietyAvg: number | null;
  anxietyPeak: number | null;
  anxietyNow: number | null;
  panicCount: number;
  episodes: PanicEpisode[];
  caffeine: 'none' | 'one' | 'twoPlus' | null;
  avoidance: boolean | null;
  approach: boolean | null;
  rumination: number | null; // 0-10
  stress: number | null;
  timeStructuring: { wakingMinutes: number; allocations: Record<TimeMode, number> } | null; // minutes
  egogram: { bankVersion: number; rotationIndex: number; answers: EgogramAnswer[] } | null;
  /** Follow-up answers keyed by time mode (games/withdrawal/intimacy). */
  followUps?: Partial<Record<TimeMode, string>>;
  note?: string;
  /** When first actually logged (epoch ms, #500); absent = unknown. */
  loggedAt?: number;
  /** Logged on a later day than `date` — shown, never silently merged. */
  backfilled?: boolean;
}
export type ReportPeriod = 'week' | 'month' | 'year';
export type Lang = 'en' | 'bn';
