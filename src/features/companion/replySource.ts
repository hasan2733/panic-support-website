/**
 * Honest reply provenance labels.
 *
 * A reply must never look like an AI answer when it was produced
 * on device, and fixed crisis/medical/panic scripts must be named as
 * such. The label is derived only from the turn result, never from
 * whether a model happened to stream.
 */
import type { CompanionTurnResult } from './turnEngine';

export type ReplySource = CompanionTurnResult['source'];
export type ReplyMode = CompanionTurnResult['mode'];

export const isSafetyScriptMode = (mode: ReplyMode | undefined): boolean =>
  mode === 'crisis' || mode === 'medical' || mode === 'panic-guide';

/** EN/BN label for one assistant reply. */
export function replySourceLabel(
  source: ReplySource | undefined,
  mode: ReplyMode | undefined,
  language: 'en' | 'bn',
): string {
  if (isSafetyScriptMode(mode)) {
    return language === 'bn'
      ? 'নির্ধারিত নিরাপত্তা স্ক্রিপ্ট'
      : 'Fixed safety script';
  }
  if (source === 'rag-llm') {
    return language === 'bn'
      ? 'এআই উত্তর · অ্যাপ লাইব্রেরি'
      : 'AI reply · app library';
  }
  // local, rag-local, fixed non-safety and offline notices are all
  // produced on this device; none may be presented as an AI reply.
  return language === 'bn' ? 'ডিভাইসেই তৈরি উত্তর' : 'On-device reply';
}
