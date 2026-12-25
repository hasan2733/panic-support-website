/**
 * On-device offline CBT & grounding companion.
 *
 * Used when the user selects "Offline CBT Guide" or when online keyless
 * endpoints are unreachable/rate-limited. Never makes network calls, never
 * diagnoses, and never generates religious texts.
 */

import { isCrisisMessage } from './crisisDetection';

/**
 * Crisis reply in the language the person wrote in (Bangla script,
 * Roman Bangla, or English). 999 — the Bangladesh national emergency
 * number — always comes first.
 */
function crisisReply(userText: string): string {
  if (/[\u0980-\u09FF]/.test(userText)) {
    return [
      'এত কষ্টের কথা সততার সঙ্গে বলার জন্য ধন্যবাদ। এই মুহূর্তে আপনার তাৎক্ষণিক, বাস্তব সাহায্য পাওয়া উচিত।',
      '',
      'অনুগ্রহ করে এখনই যোগাযোগ করুন:',
      '• প্রথমে 999 নম্বরে কল করুন — এটি বাংলাদেশের জাতীয় জরুরি নম্বর, ফ্রি এবং ২৪ ঘণ্টা খোলা।',
      '• বিশ্বস্ত কোনো আত্মীয় বা বন্ধুকে কল বা মেসেজ করুন (ওপরে "কারো কাছে পৌঁছান" বোতামটি ব্যবহার করতে পারেন)।',
      '• কাছের হাসপাতালের জরুরি বিভাগে যান, বা কাউকে সঙ্গে যেতে বলুন।',
      '',
      'এই মুহূর্তটা একা বহন করতে হবে না। এখনই একজনকে কল বা মেসেজ করতে পারবেন?',
    ].join('\n');
  }
  if (
    /\b(?:chai|chachhi|bachte|bachte|morte|attohotta|nijeke|iccha|korche|jabo)\b/i.test(
      userText,
    )
  ) {
    return [
      'Eto koshto r kotha shototar shathe bolar jonno dhonnobad. Ei muhurte apnar ekhoni bastob shahajjo pawa uchit.',
      '',
      'Onugroho kore ekhoni jogajog korun:',
      '• Prothome 999 number-e call korun — eta Bangladesh-er jatiyo joruri number, free ebong 24 ghonta khola.',
      '• Bishwasto kono attiyo ba bondhuke call ba message korun (opore "Reach someone" button-ti bebohar korte paren).',
      '• Kachher hospital-er joruri bibhage jan, ba kauke shonge jete bolun.',
      '',
      'Ei muhurto-ta eka bohon korte hobe na. Ekhoni ekjonke call ba message korte parben?',
    ].join('\n');
  }
  return [
    'Thank you for speaking honestly about how heavy things feel right now. You deserve immediate, real-world care and support.',
    '',
    'Please reach out right now:',
    '• Call 999 first — the Bangladesh national emergency number, free and open 24/7.',
    '• Contact a trusted relative or friend (you can use the "Reach someone" button at the top).',
    '• If you are near a clinic or hospital, ask someone to go with you or open Nearby Hospitals.',
    '',
    'You do not have to carry this moment alone. Can you tap one person to call or message right now?',
  ].join('\n');
}

export function generateLocalCbtReply(userText: string): string {
  const t = userText.toLowerCase();

  if (isCrisisMessage(userText)) {
    return crisisReply(userText);
  }

  if (
    /\b(quran|hadith|dua|islamic|verse|ayah|surah|allah|prayer)\b/.test(t)
  ) {
    return 'I cannot quote or generate religious texts here, so you never receive misquoted verses or hadith. You can open Faith Corner anytime for verified Qur’an passages, recitations, and authentic duas.\n\nIf you would like, tell me what is feeling heaviest right now and we can take one calm step together.';
  }

  if (
    /\b(panic|heart|racing|dizzy|breath|choking|chest|faint|dying|losing control|attack)\b/.test(
      t,
    )
  ) {
    return [
      'What you are feeling right now is intense, and it makes sense that your body feels alarmed — adrenaline surges feel scary even when they pass on their own.',
      '',
      'Let’s do one 30-second reset together:',
      '1. Drop your shoulders and unclench your jaw.',
      '2. Breathe in gently for 4 seconds, and let the out-breath fall out for 6 seconds.',
      '3. Look around and name 3 steady objects you can see right now.',
      '',
      'You can also tap "Calm space" or "Calm games" above. What is one object in the room you can see right now?',
    ].join('\n');
  }

  if (
    /\b(depress(?:ed|ion|ing)?|empty|numb|hopeless(?:ness)?|exhaust(?:ed|ing|ion)?|tired(?:ness)?|heavy|sad(?:ness)?|cry(?:ing)?|worthless|no energy|low energy|unmotivated|bed|useless|dispression|dispersion|lonely)\b/.test(
      t,
    )
  ) {
    return [
      'Depression and exhaustion make even tiny tasks feel like climbing a mountain. You do not have to fix everything today or force yourself to feel cheerful.',
      '',
      'When energy is very low, shrinking the goal helps:',
      '• Drink a few sips of water or change position.',
      '• Open Notes → Quick Check-in and just tap checkboxes (no typing needed).',
      '• Or send one short check-in message to a trusted relative or friend.',
      '',
      'On a scale of 1 to 10, how heavy does today feel — and what is the smallest possible step that feels doable in the next 5 minutes?',
    ].join('\n');
  }

  if (/\b(avoid|scared|afraid|fear|worry|what if|anxious|anxiety|nervous)\b/.test(t)) {
    return [
      'Anxious thoughts often sound like urgent predictions ("what if something terrible happens?"), even when they are just possibilities.',
      '',
      'Let’s gently test that thought one question at a time:',
      'What exact outcome is your mind predicting right now — and have you survived feeling this afraid before?',
    ].join('\n');
  }

  return [
    'I hear you. Thank you for putting what you are carrying into words.',
    '',
    'We can take this slowly, one piece at a time:',
    '• Does this feel closer to a sudden rush of panic, ongoing anxious worry, or heavy low energy?',
    '• If typing feels tiring, you can also open Calm Games, Guided Practice, or Quick Check-in in Notes.',
    '',
    'What feels most important to share first?',
  ].join('\n');
}
