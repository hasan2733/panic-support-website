/**
 * General motivational notes for anyone having a hard moment.
 *
 * These are original, non-religious notes written for this app. They are
 * intentionally kept separate from the Islamic content in faith.ts and are
 * not attributed to any motivational speaker.
 */
export const MOTIVATIONAL_NOTES = [
  {
    id: 'one-minute',
    label: 'For this minute',
    text: 'This moment is hard, and you do not have to solve everything inside it. One slow breath and one small next step are enough for now.',
  },
  {
    id: 'not-a-verdict',
    label: 'For a racing mind',
    text: 'A difficult minute is only a minute. It is not a verdict on your whole life or on the person you are becoming.',
  },
  {
    id: 'quiet-courage',
    label: 'For courage',
    text: 'Courage can be quiet. Staying, breathing, and asking for support when you need it all count.',
  },
  {
    id: 'rest',
    label: 'For rest',
    text: 'Rest is not quitting. Pausing to recover is part of how you keep going.',
  },
  {
    id: 'worth',
    label: 'For self-kindness',
    text: 'Your worth is not measured by a productive day, a calm mind, or how well you hide that you are struggling.',
  },
  {
    id: 'small-progress',
    label: 'For small progress',
    text: 'Progress can look ordinary: drinking some water, opening a window, sending one message, or writing down one honest line.',
  },
  {
    id: 'support',
    label: 'For support',
    text: 'You do not have to carry every heavy thought alone. Reaching toward a trusted person is a strong and sensible step.',
  },
  {
    id: 'hope',
    label: 'For hope',
    text: 'Feelings can feel permanent while they are loud, but they do change. Give the next hour a chance to be different from this one.',
  },
] as const;


/** Tone-specific notes for the optional Dashboard card. All are original,
 * non-religious app content; web-sourced notes remain in webNotes.ts. */
export type MotivationTone = 'gentle' | 'practical' | 'hopeful';

export interface MotivationalNote {
  id: string;
  label: string;
  text: string;
}

export const MOTIVATIONAL_NOTES_BY_TONE: Record<
  MotivationTone,
  readonly MotivationalNote[]
> = {
  gentle: [
    MOTIVATIONAL_NOTES[0],
    MOTIVATIONAL_NOTES[3],
    MOTIVATIONAL_NOTES[4],
    {
      id: 'gentle-room',
      label: 'Room to pause',
      text: 'You are allowed to take this at your own pace. There is no need to turn today into a test.',
    },
  ],
  practical: [
    MOTIVATIONAL_NOTES[5],
    MOTIVATIONAL_NOTES[6],
    {
      id: 'practical-one-thing',
      label: 'One thing at a time',
      text: 'If it helps, choose one manageable thing for now. It is also okay if the best next step is to pause.',
    },
    {
      id: 'practical-options',
      label: 'A small choice',
      text: 'You could take a break, write down what is on your mind, or reach out to someone you trust. Choose what feels useful.',
    },
  ],
  hopeful: [
    MOTIVATIONAL_NOTES[1],
    MOTIVATIONAL_NOTES[2],
    {
      id: 'hope-open-ended',
      label: 'Possibility',
      text: 'You cannot know everything about how tomorrow will feel. Leave a little room for something kind or unexpected.',
    },
  ],
};
