/**
 * General motivational notes for anyone having a hard moment.
 *
 * These are original, non-religious notes written for this app covering
 * panic recovery, anxious overwhelm, and low-energy depression days.
 */
export type MotivationTone = 'gentle' | 'practical' | 'hopeful';

export interface MotivationalNote {
  readonly id: string;
  readonly label: string;
  readonly text: string;
  readonly tone: MotivationTone;
}

export const MOTIVATIONAL_NOTES = [
  {
    id: 'one-minute',
    label: 'For this minute',
    text: 'This moment is hard, and you do not have to solve everything inside it. One slow breath and one small next step are enough for now.',
    tone: 'gentle',
  },
  {
    id: 'not-a-verdict',
    label: 'For a racing mind',
    text: 'A difficult minute is only a minute. It is not a verdict on your whole life or on the person you are becoming.',
    tone: 'hopeful',
  },
  {
    id: 'quiet-courage',
    label: 'For courage',
    text: 'Courage can be quiet. Staying, breathing, and asking for support when you need it all count.',
    tone: 'hopeful',
  },
  {
    id: 'rest',
    label: 'For rest',
    text: 'Rest is not quitting. Pausing to recover is part of how you keep going.',
    tone: 'gentle',
  },
  {
    id: 'worth',
    label: 'For self-kindness',
    text: 'Your worth is not measured by a productive day, a calm mind, or how well you hide that you are struggling.',
    tone: 'gentle',
  },
  {
    id: 'small-progress',
    label: 'For small progress',
    text: 'Progress can look ordinary: drinking some water, opening a window, sending one message, or writing down one honest line.',
    tone: 'practical',
  },
  {
    id: 'support',
    label: 'For support',
    text: 'You do not have to carry every heavy thought alone. Reaching toward a trusted person is a strong and sensible step.',
    tone: 'practical',
  },
  {
    id: 'hope',
    label: 'For hope',
    text: 'Feelings can feel permanent while they are loud, but they do change. Give the next hour a chance to be different from this one.',
    tone: 'hopeful',
  },
  {
    id: 'low-energy',
    label: 'For heavy days',
    text: 'When depression drains your battery, surviving at 20% effort is still showing up. Shrink the task until it feels gentle.',
    tone: 'gentle',
  },
  {
    id: 'body-alarm',
    label: 'For panic waves',
    text: 'A fast heartbeat or shaky hands is adrenaline doing a false alarm drill — uncomfortable, not a sign that you are broken.',
    tone: 'practical',
  },
  {
    id: 'no-perfection',
    label: 'For self-pressure',
    text: 'Anything worth doing for your healing is worth doing imperfectly — half a walk, two slow breaths, or one checked box.',
    tone: 'hopeful',
  },
  {
    id: 'reconnect',
    label: 'For connection',
    text: 'Even a two-word text to someone who cares breaks the isolation that anxiety and low mood feed on.',
    tone: 'practical',
  },
  {
    id: 'slow-forward',
    label: 'For your own pace',
    text: 'Slow is still forward. Healing does not have to look fast to be real.',
    tone: 'gentle',
  },
  {
    id: 'quiet-ask',
    label: 'For asking for quiet',
    text: 'Asking for a moment of quiet is a reasonable need, not a burden on anyone.',
    tone: 'gentle',
  },
  {
    id: 'today-not-plan',
    label: 'For unplanned days',
    text: 'Today may look nothing like the plan. That does not erase the effort you already made.',
    tone: 'hopeful',
  },
  {
    id: 'survived',
    label: 'For hard moments',
    text: 'You have survived every hard moment so far, including the ones that felt endless.',
    tone: 'hopeful',
  },
  {
    id: 'gentle-room',
    label: 'For making room',
    text: 'Make a little room around the feeling instead of arguing with it. Room is often enough.',
    tone: 'gentle',
  },
  {
    id: 'practical-one-thing',
    label: 'For the next thing',
    text: 'Pick the smallest useful thing, do only that, and let the rest wait its turn.',
    tone: 'practical',
  },
  {
    id: 'practical-options',
    label: 'For options',
    text: 'You usually have more options than anxiety admits: pause, sip water, step out, message someone.',
    tone: 'practical',
  },
  {
    id: 'hope-open-ended',
    label: 'For open endings',
    text: 'This chapter is not finished yet. Leave the ending open a little longer.',
    tone: 'hopeful',
  },
] as const;

export const MOTIVATIONAL_NOTES_BY_TONE: Record<
  MotivationTone,
  readonly MotivationalNote[]
> = {
  gentle: MOTIVATIONAL_NOTES.filter((n) => n.tone === 'gentle'),
  practical: MOTIVATIONAL_NOTES.filter((n) => n.tone === 'practical'),
  hopeful: MOTIVATIONAL_NOTES.filter((n) => n.tone === 'hopeful'),
};
