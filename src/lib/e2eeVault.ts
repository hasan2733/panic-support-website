import type { CreatedVault, E2eeMetadata, E2eeSession } from './e2ee';
export type E2eeStatus =
  | { kind: 'legacy' }
  | { kind: 'locked'; metadata: E2eeMetadata }
  | { kind: 'unlocked'; metadata: E2eeMetadata; session: E2eeSession };
export function subscribeE2ee(_fn: () => void): () => void { return () => undefined; }
export function cachedE2eeStatus(_uid: string): E2eeStatus | null { return null; }
export function clearE2eeSession(_uid?: string) { return undefined; }
export function forgetE2eeStatus(_uid: string) { return undefined; }
export async function loadE2eeStatus(_uid: string, _opts: { force?: boolean } = {}): Promise<E2eeStatus> { return { kind: 'legacy' }; }
export async function prepareEnableE2ee(_uid: string, _p: string): Promise<CreatedVault> { throw new Error('stub'); }
export async function confirmEnableE2ee(_uid: string, _c: CreatedVault, _r: boolean): Promise<{ migrated: number; remaining: number }> { return { migrated: 0, remaining: 0 }; }
export async function migrateDailyCheckins(_uid: string): Promise<{ migrated: number; remaining: number }> { return { migrated: 0, remaining: 0 }; }
export async function unlockE2ee(_uid: string, _s: string, _v: 'passphrase' | 'recovery'): Promise<void> { return undefined; }
export function lockE2ee(_uid: string) { return undefined; }
export async function destructiveResetE2ee(_uid: string): Promise<void> { return undefined; }
export async function transformPilotWrite(_uid: string, _col: string, _id: string, data: Record<string, unknown>): Promise<Record<string, unknown>> { return data; }
export async function decodePilotDocs<T extends Record<string, unknown>>(_uid: string, _col: string, docs: T[]): Promise<{ items: T[]; lockedCount: number }> { return { items: docs, lockedCount: 0 }; }
