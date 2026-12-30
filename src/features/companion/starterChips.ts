/**
 * First-open companion starter chips (#567).
 *
 * Calm, non-medical invitations only: no diagnosis, treatment, or
 * medication prompt in any language. EN/BN are parity pairs (Bangla in
 * the আপনি register); the Roman Bangla strings are curated spellings,
 * not machine transliteration, and still want a native-speaker review
 * pass before they are treated as final copy.
 *
 * Tapping a chip sends `text` in the language the user picked, so a
 * Roman Bangla user starts in Roman Bangla and the turn routes to the
 * friend/RAG path like any other Roman message.
 */
export interface CompanionStarterChip {
  label: { en: string; bn: string; roman: string };
  text: { en: string; bn: string; roman: string };
}

export const COMPANION_STARTER_CHIPS: CompanionStarterChip[] = [
  {
    label: { en: 'Breathe', bn: 'শ্বাস নিন', roman: 'Shash nin' },
    text: {
      en: 'Please guide me to breathe slowly.',
      bn: 'আমাকে ধীরে শ্বাস নিতে সাহায্য করুন।',
      roman: 'Amake dhire shash nite shahajjo korun.',
    },
  },
  {
    label: { en: 'Ground me', bn: 'গ্রাউন্ডিং', roman: 'Grounding' },
    text: {
      en: 'Please ground me, 5-4-3-2-1.',
      bn: 'আমাকে ৫-৪-৩-২-১ গ্রাউন্ডিং করান।',
      roman: 'Amake 5-4-3-2-1 grounding koran.',
    },
  },
  {
    label: { en: 'Just talk', bn: 'শুধু কথা', roman: 'Shudhu kotha' },
    text: {
      en: 'I just want to talk for a while.',
      bn: 'আমি শুধু কিছুক্ষণ কথা বলতে চাই।',
      roman: 'Ami shudhu kichukkhon kotha bolte chai.',
    },
  },
];

/** Chip copy for the active choice; Roman Bangla never falls back to EN. */
export function starterChipCopy(
  chip: CompanionStarterChip,
  language: 'en' | 'bn',
  roman: boolean,
): { label: string; text: string } {
  if (roman) return { label: chip.label.roman, text: chip.text.roman };
  return { label: chip.label[language], text: chip.text[language] };
}
