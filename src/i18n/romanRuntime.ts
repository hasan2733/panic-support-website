/**
 * Runtime state for Roman Bangla that non-component helpers can read
 * without importing LanguageContext (whose test mocks would otherwise
 * have to re-export these). LanguageProvider owns the active flag and
 * triggers the lazy load; everything else reads through here.
 */
import type { StringKey } from './LanguageContext';

export interface RomanResolver {
  translateKey(
    key: StringKey,
    bnText: string,
    enText: string,
  ): string | undefined;
  translateTr(enText: string, bnText: string): string;
}

let romanResolver: RomanResolver | null = null;
let romanLoading: Promise<void> | null = null;
let activeRomanBangla = false;

export function hasRomanResolver(): boolean {
  return romanResolver !== null;
}

export async function ensureRomanResolver(): Promise<void> {
  if (romanResolver) return;
  if (!romanLoading) {
    romanLoading = import('./bnLatn').then((mod) => {
      romanResolver = mod.createRomanResolver();
    });
  }
  await romanLoading;
}

export function setRomanBanglaActive(active: boolean): void {
  activeRomanBangla = active;
}

export function isRomanBanglaActive(): boolean {
  return activeRomanBangla;
}

export function romanKey(
  key: StringKey,
  bnText: string,
  enText: string,
): string | undefined {
  return romanResolver?.translateKey(key, bnText, enText);
}

export function romanInline(enText: string, bnText: string): string {
  return romanResolver?.translateTr(enText, bnText) ?? (bnText || enText);
}
