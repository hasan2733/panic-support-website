/**
 * Bangla / English language toggle for the core UI (issue #78).
 *
 * Scope: core navigation, Dashboard, Panic Mode, and the auth screen.
 * Any string without a Bangla translation falls back to English, and
 * user-generated content (notes, coping card, journal) is never
 * translated or altered.
 *
 * The choice is kept in localStorage so it applies on the signed-out
 * auth screen too, and — when signed in — synced to the user's own
 * settings doc (users/{uid}/settings/language), like the other synced
 * settings, so it follows the account across devices.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../context/AuthContext';
import {
  ensureRomanResolver,
  hasRomanResolver,
  romanInline,
  romanKey,
  setRomanBanglaActive,
} from './romanRuntime';

export { ensureRomanResolver, hasRomanResolver };
import { formatMessage } from './icu';
// NOTE: lib/db (Firestore) is imported dynamically below, only when
// signed in, so it stays out of the first-screen entry chunk (#123).

/** Base rendering language. Roman Bangla renders from the Bangla source. */
export type Language = 'en' | 'bn';

/** The three explicit choices offered to the user. */
export type LanguageChoice = Language | 'bn-Latn';

/** Everything supported today (en, bn, bn-Latn) is LTR. */
export const directionForLanguage = (
  language: LanguageChoice,
): 'ltr' | 'rtl' =>
  language === 'en' || language === 'bn' || language === 'bn-Latn'
    ? 'ltr'
    : 'rtl';

const SUPPORTED_LANGUAGES: readonly LanguageChoice[] = ['en', 'bn', 'bn-Latn'];

const isSupportedLanguage = (value: unknown): value is LanguageChoice =>
  typeof value === 'string' &&
  (SUPPORTED_LANGUAGES as readonly string[]).includes(value);

/**
 * The base rendering language for a choice. Roman Bangla uses English
 * numbers/dates (Latin digits) while its text comes from the Bangla
 * dictionary via the lazy resolver below.
 */
const baseLanguage = (choice: LanguageChoice): Language =>
  choice === 'bn' ? 'bn' : 'en';

export const LANGUAGE_STORAGE_KEY = 'psw_language';

const en = {
  'nav.home': 'Home',
  'nav.notes': 'Notes',
  'nav.practice': 'Practice',
  'nav.learn': 'Learn',
  'nav.chat': 'Chat',
  'nav.more': 'More',
  'nav.checkin': 'Daily check-in',
  'nav.routine': 'Medicine & routine',
  'header.routineShort': 'Medicine',
  'header.hospitalsShort': 'Hospitals',
  'dash.cardCheckinTitle': 'Daily check-in',
  'dash.cardCheckinBody':
    'Where your time went, five inner voices, your patterns — 2 minutes each evening.',
  'nav.episodes': 'Episode tracker',
  'nav.faith': 'Faith corner',
  'nav.hospitals': 'Nearby hospitals',
  'nav.settings': 'Settings',
  'nav.calmPlan': 'My calm plan',
  'nav.community': 'Community',
  'nav.navigation': 'Navigation',
  'nav.skipToMain': 'Skip to main content',
  'shortcuts.title': 'Keyboard shortcuts',
  'shortcuts.intro': 'A few calm ways to move around with the keyboard.',
  'shortcuts.openHelp': 'Open this shortcut help',
  'shortcuts.openCheckIn': 'Open Daily Check-in',
  'shortcuts.closeDialog': 'Close the open dialog',
  'shortcuts.moveFocus': 'Move between controls',
  'shortcuts.soundGarden': 'Play a Sound Garden stone',
  'shortcuts.sendChat': 'Send the chat message',
  'shortcuts.newLineChat': 'Start a new line in chat',
  'shortcuts.close': 'Close',
  'nav.collapse': 'Collapse navigation',
  'nav.expand': 'Expand navigation',
  'nav.calmSpace': 'Calm space',
  'title.panic': 'Panic Mode',
  'title.about': 'About',
  'nav.reachSomeone': 'Reach someone',
  'nav.reachRelative': 'Reach relative or friend',
  'nav.reachHint': 'Call, WhatsApp, SMS, or email support',
  'app.reachOut': 'Reach out',
  'header.language': 'Language',
  'header.toNight': 'Switch to night theme',
  'header.toDay': 'Switch to day theme',

  'auth.tagline': 'Private · Calm · Yours',
  'auth.subtitle':
    'A quiet place to practice calm, understand panic, and grow confidence — one small step at a time.',
  'auth.welcomeBack': 'Welcome back',
  'auth.createSpace': 'Create your space',
  'auth.resetTitle': 'Reset your password',
  'auth.email': 'Email',
  'auth.yourName': 'Your name',
  'auth.namePlaceholder': 'Name shown on your dashboard',
  'auth.password': 'Password',
  'auth.passwordHint': 'At least 6 characters.',
  'auth.show': 'Show',
  'auth.hide': 'Hide',
  'auth.showPassword': 'Show password',
  'auth.hidePassword': 'Hide password',
  'auth.pleaseWait': 'Please wait…',
  'auth.signIn': 'Sign in',
  'auth.createAccount': 'Create account',
  'auth.sendReset': 'Send reset email',
  'auth.newHere': 'New here? Create an account',
  'auth.forgot': 'Forgot your password?',
  'auth.backToSignIn': 'Back to sign in',
  'auth.guestHelp': 'I need help now — open a calm space without an account',
  'auth.google': 'Continue with Google',
  'auth.reload': 'Reload app',
  'auth.nameRequired': 'Please enter your name to create your account.',
  'auth.resetSent': 'Password reset email sent. Check your inbox.',
  'auth.somethingWrong': 'Something went wrong.',
  'about.link': 'About this app, our story',
  'chat.conversation': 'Conversation',
  'chat.quickPrompts': 'Quick prompts',
  'chat.supportPanel': 'Quick support and starter prompts',
  'chat.privacyNote':
    'Privacy: cloud AI chat sends your messages to an external AI provider (Keyless AI or OpenRouter) to generate replies. Before sending, this device removes personal details it recognises, such as phone numbers, emails, exact addresses and codes — a best effort, not a guarantee, so please avoid sharing sensitive details. The Offline CBT Guide stays fully on this device and sends nothing.',
  'chat.autoRouteSwitching':
    '{from} is busy right now — trying {to} instead. No need to resend your message.',
  'chat.autoRouteSwitched': '{from} was busy, so this reply came from {to}.',
  'chat.autoRouteOffline':
    'The free models are busy right now, so this reply came from the Offline CBT Guide on your device.',
  'auth.verifyTitle': 'Verify your email',
  'auth.verifyBody':
    'We sent a verification link to your email. Open it, then come back here. This keeps fake and bot accounts out of your space. Link sent to:',
  'auth.verifyCheck': 'I verified — continue',
  'auth.verifyResend': 'Resend verification email',
  'auth.verifySent':
    'Verification email sent. Check your inbox and spam folder.',
  'auth.verifyNotYet':
    'Not verified yet. Open the link in your email, then tap continue again.',
  'auth.verifySignOut': 'Use a different account',
  'auth.verifyDelete': 'Delete this account instead',

  'dash.goodMorning': 'Good morning',
  'dash.goodAfternoon': 'Good afternoon',
  'dash.goodEvening': 'Good evening',
  'dash.cardNotesTitle': 'Notes: feel, think, behave',
  'dash.cardNotesBody': '30-second checkboxes & prompts or full CBT records.',
  'dash.cardPracticeTitle': 'Practice & synced audio',
  'dash.cardPracticeBody':
    'Guided audio synced with transcript + spoken steps.',
  'dash.cardChatTitle': 'Talk to AI companion',
  'dash.cardChatBody': 'Free keyless AI models + offline CBT guide.',
  'dash.cardReachTitle': 'Reach relative or friend',
  'dash.cardReachBody': '1-tap Call, WhatsApp, SMS, Share, or Email.',
  'dash.cardFaithTitle': 'Quotes & Faith corner',
  'dash.cardFaithBodyOn':
    'Hourly motivational notes, plus the faith or reflection path you chose.',
  'dash.cardFaithBodyOff':
    'Hourly motivational notes, plus optional faith or secular reflection you can choose yourself.',
  'dash.cardEpisodesTitle': 'Episode tracker',
  'dash.cardEpisodesBody': 'Spot patterns and build confidence after attacks.',
  'dash.cardHospitalsTitle': 'Nearby hospitals',
  'dash.cardHospitalsBody': 'Find emergency clinics around your location.',
  'dash.cardLearnTitle': 'Learning library',
  'dash.cardLearnBody': 'Latest panic/anxiety research & clear CBT guides.',
  'dash.cardSettingsTitle': 'Settings & safety plan',
  'dash.cardSettingsBody':
    'Themes, trusted contacts, API key, and data export.',
  'dash.toolbox': 'My toolbox',
  'dash.toolboxEdit': 'Edit',
  'dash.toolboxDone': 'Done',
  'empty.notesTitle': 'No notes yet',
  'empty.notesBody':
    'Nothing here yet — write your first note when you feel ready. A few taps is enough.',
  'empty.notesCta': 'Write your first note',
  'empty.episodesTitle': 'No episodes logged yet',
  'empty.episodesBody':
    'Nothing here yet — log an episode when you feel ready. Each record helps you notice patterns over time.',
  'empty.episodesCta': 'Log your first episode',
  'episodes.panicLogged': 'panic episodes logged',
  'episodes.notCounted':
    '{n} marked “not panic / unsure” — not counted as panic.',
  'episodes.fromCheckin': 'From daily check-in',
  'episodes.linkedCheckin': 'Linked to daily check-in',
  'episodes.todaySummary':
    'Today: {panic} panic episode(s) in the tracker. Your daily check-in shows the same count — logging in both places never double-counts.',
  'episodes.checkinAlready':
    'A panic from today’s check-in is already logged here. Logging another entry adds a separate episode.',
  'dash.toolboxEmpty': 'Pin the tools you use most so they are one tap away.',
  'dash.toolboxPin': 'Pin',
  'dash.toolboxUnpin': 'Unpin',
  'dash.toolboxUp': 'Move earlier',
  'dash.toolboxDown': 'Move later',
  'dash.toolboxAdd': 'Add a tool to your toolbox',
  'dash.toolboxFull':
    'The toolbox is full (6 tools). Unpin one to add another.',
  'dash.hiddenNotes': 'Motivational notes are hidden.',
  'dash.showEncouragement': 'Show encouragement',
  'dash.motivational': 'Motivational',
  'dash.next': 'Next',
  'dash.moodTitle': 'How are you feeling right now?',
  'dash.moodCalm': 'Calm',
  'dash.moodOkay': 'Okay',
  'dash.moodAnxious': 'Anxious',
  'dash.moodTense': 'Tense',
  'dash.moodLow': 'Low',
  'dash.moodNoted': 'Noted. Whatever you feel right now is allowed to be here.',
  'dash.moodPrivate':
    'A private check-in, saved only under your account. Nothing is shared.',
  'dash.progress': 'Your progress',
  'dash.progressSub': 'Gentle signals of the work you are doing.',
  'dash.metricPractices': 'Practices',
  'dash.metricNotes': 'Notes',
  'dash.metricLogged': 'Logged',
  'dash.metricStreak': 'Day streak',
  'dash.smallStep': 'A small step for today',
  'dash.doneToday': 'Done today',
  'dash.saving': 'Saving…',
  'dash.markDone': 'Mark as done',
  'dash.smallStepNote':
    'Doing one meaningful thing, even with some anxiety present, is how confidence grows.',

  'dash.progressEmptyTitle': 'Your progress will grow here',
  'dash.progressEmptyBody':
    'Practices, notes, and gentle streaks will appear here as you use your space. There is nothing to catch up on — start with one small, kind step.',
  'dash.quoteAuto': 'Auto-updates hourly',
  'dash.quoteIslamic': 'Islamic',
  'dash.quoteFaithLink': 'Open full Faith & Quotes space →',
  'dash.today': 'Today',
  'dash.todayMood': 'Mood',
  'dash.todayCheckin': 'Daily check-in',
  'dash.todaySleep': 'Sleep',
  'dash.todayPractice': 'Practice',
  'dash.done': 'Done',
  'dash.notYet': 'Not yet',
  'dash.moodScore': '{score}/10',
  'dash.sleepValue': '{hours}h · {quality}',
  'dash.practiceCount': '{n} today',
  'dash.loadingToday': 'Loading today…',
  'dash.nextStep': 'One gentle next step',
  'dash.nextMood':
    'Pick the face that fits right now — ten seconds, nothing to explain.',
  'dash.nextSleep': "Note last night's sleep, roughly is fine.",
  'dash.nextPractice': 'One short practice counts. Two minutes is enough.',
  'dash.nextCheckin':
    "Today's check-in takes about two minutes, whenever you are ready.",
  'dash.nextDoneTitle': 'Everything gentle is done for today',
  'dash.nextDoneBody':
    'Mood, sleep, practice and check-in are all noted. Rest is allowed.',
  'dash.chooseMood': 'Choose a mood',
  'dash.logSleep': 'Log sleep',
  'dash.goPractice': 'Open practice',
  'dash.goCheckin': 'Open daily check-in',
  'dash.pattern': 'Your last 7 days',
  'dash.weekActive': 'Active days',
  'dash.weekCheckins': 'Check-ins',
  'dash.weekSleepAvg': 'Avg sleep',
  'dash.sleepNights': '{n, plural, one {# night} other {# nights}}',
  'dash.legendCheckin': 'Check-in day',
  'dash.legendActive': 'Active day',
  'dash.legendNone': 'No log yet',
  'dash.legendEpisodes': 'Episodes',
  'dash.ofSeven': '{n} of 7',
  'dash.welcomeTitle': 'Welcome — start small',
  'dash.welcomeBody':
    'Nothing is logged yet, and there is nothing to catch up on. One mood tap or a two-minute check-in is a complete start.',
  'dash.welcomeGuestBody':
    "You are browsing as a guest. Today's check-in keeps your mood and patterns on this device only — no account needed.",
  'dash.welcomeCta': "Do today's check-in",
  'dash.moodGuest':
    "Mood faces save to an account. As a guest, today's check-in keeps your mood on this device.",
  'theme.legend': 'Theme',
  'theme.day': 'Day — light and fresh',
  'theme.night': 'Night — low-light colours',
  'theme.read': 'Read — warm paper tones',
  'theme.ocean': 'Ocean Mist — cool blue-teal calm',
  'theme.harbor': 'Harbor Slate — soft coastal calm',
  'theme.sage': 'Forest Sage — soft green shade',
  'theme.sand': 'Warm Sand — quiet stone linen',
  'theme.lavender': 'Lavender Dusk — gentle violet evening',
  'theme.rose': 'Rose Dawn — soft warm morning',
  'theme.midnight': 'Midnight — deep blue night',
  'theme.moss': 'Moss Night — deep pine stillness',
  'theme.dusk': 'Quiet Dusk — soft plum evening',
  'sleep.title': 'Sleep last night',
  'sleep.sub':
    "A quick note of hours and quality, kept private under your account. You can edit today's entry any time today.",
  'sleep.hours': 'Hours',
  'sleep.quality': 'Quality',
  'sleep.poor': 'Poor',
  'sleep.okay': 'Okay',
  'sleep.good': 'Good',
  'sleep.great': 'Great',
  'sleep.saving': 'Saving…',
  'sleep.update': 'Update sleep',
  'sleep.log': 'Log sleep',
  'sleep.noted': 'Noted. Thank you.',
  'sleep.hoursError': 'Please enter hours between 0 and 24.',
  'sleep.saveError':
    'That could not be saved. Please check your connection and try again.',
  'sleep.sideBySide': 'Sleep and mood, side by side',
  'sleep.daysChoice': 'Choose how many days to show',
  'sleep.days': '{n} days',
  'sleep.loading': 'Loading your sleep log…',
  'sleep.caption':
    'Sleep hours and quality alongside same-day mood check-ins for the last {days} days. Blank sleep means no entry that night.',
  'sleep.date': 'Date',
  'sleep.sleep': 'Sleep',
  'sleep.moodThatDay': 'Mood that day',
  'sleep.noEntry': 'No sleep entry',
  'sleep.noMood': 'No mood check-in',
  'sleep.note':
    'This is a descriptive view of your own entries only — it does not show that sleep causes any particular mood.',
  'sleep.noteMore':
    ' Keep logging; patterns are easier to notice with more days recorded.',

  'panic.youAreHere': 'You are here',
  'panic.youAreSafe': 'One moment at a time.',
  'panic.feelingPass':
    'This feeling is uncomfortable, and panic waves usually pass. This app cannot tell whether symptoms need medical care — if you have chest pain, trouble breathing, fainting, or feel unsafe, call 999 or seek urgent care.',
  'panic.reachSomeone': 'Reach someone',
  'panic.close': 'Close panic mode',
  'worry.tab': 'Worry balloon',
  'worry.intro': 'Write one worry, or pick a phrase, then let it float away.',
  'worry.privacy':
    'Your worry stays on your screen only and is never saved or sent. Only a count of released balloons is kept in your practice history.',
  'worry.inputLabel': 'Your worry',
  'worry.placeholder': 'Type a worry here…',
  'worry.presetsLabel': 'Quick phrases',
  'worry.preset1': 'My heart is racing',
  'worry.preset2': 'I feel out of control',
  'worry.preset3': 'What if something goes wrong?',
  'worry.preset4': 'I cannot stop thinking',
  'worry.float': 'Let it float',
  'worry.floating': 'Your worry is floating away.',
  'worry.skyLabel': 'Floating worries',
  'worry.hideWords': 'Hide my words',
  'worry.hideWordsHint':
    'The balloon floats with a cloud instead of your words, and typing stays masked.',
  'garden.tab': 'Sound garden',
  'garden.intro':
    'Tap a stone and listen. Every sound fits together — there is no score and nothing to get wrong.',
  'garden.stonesLabel': 'Tone stones',
  'garden.keyboardHint': 'Keyboard: press 1–7 to play a stone.',
  'garden.stone': 'Tone stone {n}',
  'garden.played': 'Tone {n} played.',
  'garden.mute': 'Mute sound',
  'garden.unmute': 'Unmute sound',
  'garden.muted': 'Sound muted.',
  'garden.unmuted': 'Sound on.',
  'garden.listen': 'Listen',
  'garden.stopListening': 'Stop listening',
  'garden.listening': 'Gentle tones are playing. Stop any time.',
  'garden.listeningStopped': 'Listening stopped.',
  'garden.privacy':
    'Your mute and volume choices are saved on this device, and a count of stone plays is kept in your practice history. Nothing else is sent anywhere.',
  'reset.intro':
    'A short guided reset for a panic wave. One small step at a time — skip anything that does not help.',
  'reset.start': 'Start the reset',
  'reset.privacy':
    'This stays on your screen. Finishing keeps only a count in your practice history — nothing else is saved or sent.',
  'reset.stepOf': 'Step {current} of {total}',
  'reset.shouldersTitle': 'Drop your shoulders',
  'reset.shouldersBody':
    'Unclench your jaw. Let your shoulders fall away from your ears. Shake your hands out gently if that helps.',
  'reset.breathTitle': 'Three slow breaths',
  'reset.breathBody':
    'Follow the circle, or just the numbers. Nothing to force — easy, unforced breaths.',
  'reset.breatheIn': 'Breathe in…',
  'reset.breatheOut': 'Breathe out…',
  'reset.breathCount': 'Breath {current} of {total}',
  'reset.pause': 'Pause',
  'reset.resume': 'Resume',
  'reset.coldTitle': 'Something cold',
  'reset.coldBody':
    'Splash cold water on your face, or hold something cold — a bottle, a spoon, a wet cloth. The cold can help your body settle.',
  'reset.coldOptional':
    'Completely optional. Skip it if cold is not for you right now.',
  'reset.feetTitle': 'Feet on the floor',
  'reset.feetBody':
    'Press both feet flat into the floor. Feel the ground holding you. Now look around and name one colour you can see.',
  'reset.doneTitle': 'You did it',
  'reset.doneBody':
    'You are here, in this moment. This wave usually eases with time. Stay seated, sip some water if you can. If you have worrying physical symptoms or feel unsafe, call 999 first.',
  'reset.next': 'Next',
  'reset.back': 'Back',
  'reset.skip': 'Skip this step',
  'reset.exit': 'Exit',
  'reset.restart': 'Do it again',
  'reset.tab': 'One-minute reset',
  'games.calmNow': 'I need calm now',
  'games.calmNowHint': 'One tap: a short guided reset, step by step.',
  'panic.tabAll': 'All calm tools',
  'panic.tabBreathing': 'Breathing',
  'panic.tabGames': 'Interactive games',
  'panic.tabGrounding': '5-4-3-2-1 Grounding',
  'panic.breathingGuide': 'Breathing guide',
  'panic.breathingIntro':
    'Optional: choose a pattern and follow the circle. Nothing to force — skip this if breath focus bothers you.',
  'panic.patternCalm': 'Calm 4–6',
  'panic.patternBox': 'Box 4–4–4–4',
  'panic.patternRelax': 'Relax 4–7–8',
  'panic.patternCoherent': 'Coherent 5.5–5.5',
  'panic.patternTriangle': 'Triangle 4–4–4',
  'panic.startBreathing': 'Start breathing guide',
  'panic.breatheIn': 'Breathe in',
  'panic.hold': 'Hold',
  'panic.breatheOut': 'Breathe out',
  'panic.rest': 'Rest',
  'panic.stop': 'Stop',
  'panic.inWord': 'in',
  'panic.holdWord': 'hold',
  'panic.outWord': 'out',
  'panic.restWord': 'rest',
  'panic.breath': 'breath',
  'panic.breaths': 'breaths',
  'panic.easyUnforced': 'easy, unforced',
  'panic.groundingTitle': 'Grounding: 5-4-3-2-1',
  'panic.atYourPace': 'At your pace',
  'panic.guided60': '60-second guided',
  'panic.promptSee': 'Tap 5 things you can see around you.',
  'panic.promptFeel': 'Tap 4 things you can feel (clothes, chair, air, floor).',
  'panic.promptHear': 'Tap 3 sounds you can hear right now.',
  'panic.promptSmell': 'Tap 2 things you can smell (or notice fresh air).',
  'panic.promptTaste': 'Tap 1 thing you can taste (or sip water).',
  'panic.tapCircles':
    'Tap each circle as you notice one ({done}/{total}). No rush.',
  'panic.wellDone': 'Well done.',
  'panic.hereMoment':
    'You are here, in this moment. This wave usually eases with time.',
  'panic.doAgain': 'Do it again',
  'panic.back': 'Back',
  'panic.next': 'Next',
  'panic.finish': 'Finish',
  'panic.gamesTitle': 'Interactive calming games',
  'panic.copingCard': 'My coping card',
  'panic.edit': 'Edit',
  'panic.cancel': 'Cancel',
  'panic.writeCalm': 'Write this when you are calm, read it when you need it.',
  'panic.saveCoping': 'Save coping card',
  'panic.saving': 'Saving…',
  'panic.letItBe': 'Let it be there',
  'panic.letItBeBody':
    'You do not have to fight this feeling or make it disappear. Try to let it be present, like a wave passing through. Keep doing one small, safe thing — sit, sip water, feel your feet on the floor.',
  'panic.logNote':
    'When it passes, logging what happened builds evidence that you got through it.',
  'panic.logEpisode': 'Log this episode',
  'panic.guestNote':
    'Guest mode: calming tools work without an account. Anything you save as a guest stays on this device.',
  'panic.reachOutTitle': 'Need a person right now?',
  'panic.reachOutBody':
    'In immediate danger, call 999 first (free, 24/7). Kaan Pete Roi 09612-119911 is open daily 3pm–3am (not 24/7; a normal call charge may apply). You do not need an account to reach out — or reach a trusted person below.',
  'panic.call999': 'Call 999 (emergency)',
  'panic.reachOutBodySignedIn':
    'In immediate danger, call 999 first (free, 24/7). Kaan Pete Roi 09612-119911 is open daily 3pm–3am (not 24/7; a normal call charge may apply). Or reach a trusted person below.',
  'panic.callKaan':
    'Kaan Pete Roi 09612-119911 (daily 3pm–3am, not 24/7; normal call charge may apply)',
  'error.eyebrow': 'Something went wrong',
  'error.title': 'The app hit an unexpected problem',
  'error.body':
    'Your data is safe. You can reload the app, or stay here in a calm space for a moment first.',
  'error.reload': 'Reload app',
  'error.calm': 'Open calm space',
  'error.calmTitle': 'A quiet moment, right here',
  'error.calmBody':
    'Drop your shoulders and unclench your jaw. Breathe in gently for 4 seconds, then let the out-breath fall out for 6. Name 3 steady things you can see. If you feel unsafe or have worrying physical symptoms, call 999.',
  'error.call999': 'Call 999 (emergency)',
  'offline.body':
    "You're offline. Calm space, breathing, grounding, games and helplines still work. Your safety plan or chat may need a connection the first time. Sync will resume when you're back online.",
  'offline.dismiss': 'Dismiss offline notice',
  'footer.navLabel': 'Footer',
  'footer.builtWith': 'Built with ❤️ by',
  'chat.unsavedTitle': 'This reply could not be saved',
  'chat.unsavedBody':
    'It is still shown here so you do not lose it. Check your connection, then try saving again — no need to send your message again.',
  'chat.retrySave': 'Try saving again',
  'chat.savingReply': 'Saving…',

  'admin.roleAdmin': 'Admin',
  'admin.roleModerator': 'Moderator',
  'admin.roleBadgeLabel': 'Your role: {role}',
  'admin.checkingRole': 'Checking your access…',
  'admin.kickerAdmin': 'Owner Console · Verified session',
  'admin.kickerModerator': 'Moderator Console · Verified session',
  'admin.subModerator':
    'Moderator dashboard for live notes across Practice, Learning, Faith, and Motivational sections. Member directory and activity are not visible to moderators.',
  'admin.gateExplain':
    'Admins sign in with the owner GitHub account or the verified owner email. Moderators sign in with the verified email the admin appointed, then open /admin.',
  'admin.restrictedKicker': 'Restricted · Owner Console',
  'admin.secretTitle': 'Secret Admin Access',
  'admin.accessDenied': 'Access denied for current session',
  'admin.verificationPending': 'One quick security check remaining',
  'admin.verificationPendingBody':
    'Your Firebase account email is not marked verified yet. Verify it once via email (or sign in with GitHub) to unlock admin controls.',
  'admin.sendVerification': 'Send verification link',
  'admin.checkVerification': 'Check verification',
  'admin.connecting': 'Connecting…',
  'admin.continueGithub': 'Continue with GitHub',
  'admin.githubRedirect': 'Use GitHub redirect instead (if popup is blocked)',
  'admin.firebaseEmail': 'Firebase account email',
  'admin.firebasePassword': 'Password',
  'admin.firebaseSignIn': 'Sign in with Firebase',
  'admin.signInFirebaseEmail': 'Sign in with Firebase email',
  'admin.signOut': 'Sign out current account',
  'admin.backToApp': 'Back to Panic Support',
  'admin.searchUsers': 'Search users',
  'admin.sortUsers': 'Sort users',
  'admin.searchUsersPlaceholder': 'Search by name, email, provider, or UID…',
  'admin.showingMembers': 'Showing {shown} of {total} member(s).',
  'admin.noMatchingMembers': 'No matching members yet',
  'admin.membersAppear':
    'Signed-in accounts appear here automatically when members sign in and open the app.',
  'admin.unauthorizedExplain':
    'This account is not an admin or moderator yet. If the admin appointed you as a moderator, sign in with that exact verified email, then open /admin again.',
  'admin.rulesBanner':
    'Moderator access needs the new Firestore rules published in Firebase Console. Admin access still works; moderator sign-in will work once the rules are published.',
  'admin.roleCheckFailed':
    'Could not check your access right now. Check your connection and reload.',
  'admin.moderatorsTab': 'Moderators',
  'admin.moderatorsTitle': 'Moderators',
  'admin.moderatorsSub':
    'Moderators can manage site notes until their access expires. They cannot see the member directory. Only the admin can appoint or remove moderators.',
  'admin.moderatorsCannotManage':
    'Moderators cannot manage moderators. Ask the admin if someone should be added or removed.',
  'admin.addModerator': 'Add a moderator',
  'admin.moderatorEmailLabel': 'Moderator email',
  'admin.moderatorEmailPlaceholder': 'name@example.com',
  'admin.appoint': 'Appoint moderator',
  'admin.appointing': 'Appointing…',
  'admin.appointHint':
    'Use the exact email they will sign in with. It must be a verified email on their account.',
  'admin.invalidEmail': 'Enter a valid email address.',
  'admin.ownerEmailError':
    'That is the owner email — the owner is already the admin.',
  'admin.alreadyModerator': '{email} is already a moderator.',
  'admin.appointed':
    '{email} is now a moderator. They can sign in with that verified email and open /admin.',
  'admin.appointFailed': 'Could not appoint this moderator. Please try again.',
  'admin.noModerators': 'No moderators yet',
  'admin.noModeratorsBody':
    'Add one by email above, or appoint a member from the Users tab.',
  'admin.appointedOn': 'Appointed {date}',
  'admin.removeModerator': 'Remove',
  'admin.removeModeratorConfirm':
    'Remove {email} as moderator? They will lose moderator access right away.',
  'admin.confirmRemove': 'Confirm remove',
  'admin.cancel': 'Cancel',
  'admin.removed': '{email} is no longer a moderator.',
  'admin.removeFailed': 'Could not remove this moderator. Please try again.',
  'admin.moderatorsLoadFailed': 'Could not load the moderator list.',
  'admin.appointFromDirectory': 'Appoint as moderator',
  'admin.moderatorBadge': 'Moderator',
  'admin.directoryReadOnly':
    'The member directory is visible to the owner admin only.',
  'admin.sortRecent': 'Sort: Newest members first',
  'admin.sortName': 'Sort: Name (A–Z)',
  'admin.sortActivity': 'Sort: Most activity',
  'admin.showDetails': 'Show details',
  'admin.hideDetails': 'Hide details',
  'admin.detailProvider': 'Sign-in provider',
  'admin.detailJoined': 'Joined',
  'admin.detailLastActive': 'Last active',
  'admin.detailEmail': 'Email',
  'admin.detailUid': 'User ID',
  'admin.unknown': 'Unknown',
  'admin.statPractices': 'Practice sessions',
  'admin.statMoods': 'Mood check-ins',
  'admin.statThoughts': 'Thought / CBT entries',
  'admin.statEpisodes': 'Panic episodes',
  'admin.statSleep': 'Sleep logs',
  'admin.statFaith': 'Faith notes',
  'admin.statReflections': 'Reflections',
  'admin.contentSearchLabel': 'Search notes',
  'admin.contentSearchPlaceholder': 'Search title, text, or reference…',
  'admin.contentStatusLabel': 'Filter by status',
  'admin.contentAll': 'All statuses',
  'admin.contentPublished': 'Published',
  'admin.contentDraft': 'Draft / hidden',
  'admin.contentShowing': 'Showing {shown} of {total} note(s).',
  'admin.noContentMatch': 'No notes match these filters',
  'admin.noContentMatchBody':
    'Try a different section, status, or search word.',
} as const;

export type StringKey = keyof typeof en;

const bn: Partial<Record<StringKey, string>> = {
  'nav.home': 'হোম',
  'nav.notes': 'নোট',
  'nav.practice': 'অনুশীলন',
  'nav.learn': 'শিখুন',
  'nav.chat': 'চ্যাট',
  'nav.more': 'আরও',
  'nav.episodes': 'এপিসোড ট্র্যাকার',
  'nav.checkin': 'দৈনিক চেক-ইন',
  'nav.routine': 'ওষুধ ও রুটিন',
  'header.routineShort': 'ওষুধ',
  'header.hospitalsShort': 'হাসপাতাল',
  'dash.cardCheckinTitle': 'দৈনিক চেক-ইন',
  'dash.cardCheckinBody':
    'সময় কোথায় গেছে, পাঁচটি ভেতরের কণ্ঠ, আপনার প্যাটার্ন — প্রতি সন্ধ্যায় ২ মিনিট।',
  'nav.faith': 'বিশ্বাস ও উক্তি',
  'nav.hospitals': 'কাছের হাসপাতাল',
  'nav.settings': 'সেটিংস',
  'nav.calmPlan': 'আমার শান্ত পরিকল্পনা',
  'nav.community': 'কমিউনিটি',
  'nav.navigation': 'নেভিগেশন',
  'nav.skipToMain': 'মূল বিষয়বস্তুতে যান',
  'shortcuts.title': 'কীবোর্ড শর্টকাট',
  'shortcuts.intro': 'কীবোর্ড দিয়ে চলাচলের কয়েকটি সহজ উপায়।',
  'shortcuts.openHelp': 'এই শর্টকাট সাহায্য খুলুন',
  'shortcuts.openCheckIn': 'দৈনিক চেক-ইন খুলুন',
  'shortcuts.closeDialog': 'খোলা ডায়ালগ বন্ধ করুন',
  'shortcuts.moveFocus': 'কন্ট্রোলগুলোর মধ্যে যান',
  'shortcuts.soundGarden': 'সাউন্ড গার্ডেনের পাথর বাজান',
  'shortcuts.sendChat': 'চ্যাট বার্তা পাঠান',
  'shortcuts.newLineChat': 'চ্যাটে নতুন লাইন শুরু করুন',
  'shortcuts.close': 'বন্ধ করুন',
  'nav.collapse': 'নেভিগেশন ছোট করুন',
  'nav.expand': 'নেভিগেশন বড় করুন',
  'nav.calmSpace': 'শান্ত জায়গা',
  'title.panic': 'প্যানিক মোড',
  'title.about': 'সম্পর্কে',
  'nav.reachSomeone': 'কারো সঙ্গে যোগাযোগ করুন',
  'nav.reachRelative': 'আত্মীয় বা বন্ধুর সঙ্গে যোগাযোগ করুন',
  'nav.reachHint': 'কল, WhatsApp, SMS বা ইমেইলে সহায়তা',
  'app.reachOut': 'সাহায্য চান',
  'header.language': 'ভাষা',
  'header.toNight': 'রাতের থিমে যান',
  'header.toDay': 'দিনের থিমে যান',

  'auth.tagline': 'একান্ত · শান্ত · শুধু আপনার',
  'auth.subtitle':
    'শান্ত থাকার অনুশীলন, প্যানিক বোঝা আর আত্মবিশ্বাস বাড়ানোর নিরিবিলি জায়গা — একটা করে ছোট ধাপে।',
  'auth.welcomeBack': 'আবার স্বাগতম',
  'auth.createSpace': 'আপনার জায়গা তৈরি করুন',
  'auth.resetTitle': 'পাসওয়ার্ড রিসেট করুন',
  'auth.email': 'ইমেইল',
  'auth.yourName': 'আপনার নাম',
  'auth.namePlaceholder': 'ড্যাশবোর্ডে দেখানো নাম',
  'auth.password': 'পাসওয়ার্ড',
  'auth.passwordHint': 'কমপক্ষে 6টি অক্ষর।',
  'auth.show': 'দেখান',
  'auth.hide': 'লুকান',
  'auth.showPassword': 'পাসওয়ার্ড দেখান',
  'auth.hidePassword': 'পাসওয়ার্ড লুকান',
  'auth.pleaseWait': 'অনুগ্রহ করে অপেক্ষা করুন…',
  'auth.signIn': 'সাইন ইন করুন',
  'auth.createAccount': 'অ্যাকাউন্ট তৈরি করুন',
  'auth.sendReset': 'রিসেট ইমেইল পাঠান',
  'auth.newHere': 'এখানে নতুন? অ্যাকাউন্ট খুলুন',
  'auth.forgot': 'পাসওয়ার্ড ভুলে গেছেন?',
  'auth.backToSignIn': 'সাইন-ইনে ফিরুন',
  'auth.guestHelp':
    'আমার এখনই সাহায্য দরকার — অ্যাকাউন্ট ছাড়াই মন শান্ত করার জায়গায় যান',
  'auth.google': 'Google দিয়ে চালিয়ে যান',
  'auth.reload': 'অ্যাপ আবার লোড করুন',
  'auth.nameRequired': 'অ্যাকাউন্ট তৈরি করতে আপনার নাম লিখুন।',
  'auth.resetSent': 'পাসওয়ার্ড রিসেট ইমেইল পাঠানো হয়েছে। আপনার ইনবক্স দেখুন।',
  'auth.somethingWrong': 'কিছু একটা ভুল হয়েছে।',
  'about.link': 'এই অ্যাপ সম্পর্কে, আমাদের গল্প',
  'chat.conversation': 'কথোপকথন',
  'chat.quickPrompts': 'তৈরি বাক্য',
  'chat.supportPanel': 'সহায়তা ও শুরু করার তৈরি বাক্য',
  'chat.privacyNote':
    'গোপনীয়তা: ক্লাউড AI চ্যাট উত্তর তৈরির জন্য আপনার বার্তা বাইরের AI প্রোভাইডারের কাছে পাঠায় (Keyless AI বা OpenRouter)। পাঠানোর আগে এই ডিভাইস চেনা ব্যক্তিগত তথ্য সরিয়ে দেয়, যেমন ফোন নম্বর, ইমেইল, সঠিক ঠিকানা আর কোড — এটি সর্বোচ্চ চেষ্টা, নিশ্চয়তা নয়, তাই সংবেদনশীল তথ্য না দেওয়াই ভালো। Offline CBT Guide সম্পূর্ণ এই ডিভাইসেই থাকে, কিছুই পাঠায় না।',
  'chat.autoRouteSwitching':
    '{from} এখন ব্যস্ত আছে — তার বদলে {to} দিয়ে চেষ্টা করছি। আপনার বার্তা আবার পাঠাতে হবে না।',
  'chat.autoRouteSwitched': '{from} ব্যস্ত ছিল, তাই এই উত্তরটি {to} থেকে এসেছে।',
  'chat.autoRouteOffline':
    'ফ্রি মডেলগুলো এখন ব্যস্ত আছে, তাই এই উত্তরটি আপনার ডিভাইসের Offline CBT Guide থেকে এসেছে।',
  'auth.verifyTitle': 'আপনার ইমেইল যাচাই করুন',
  'auth.verifyBody':
    'আমরা আপনার ইমেইলে একটি যাচাই লিংক পাঠিয়েছি। লিংকটি খুলে এখানে ফিরে আসুন। এতে ভুয়া ও বট অ্যাকাউন্ট আপনার জায়গায় ঢুকতে পারে না। লিংক পাঠানো হয়েছে:',
  'auth.verifyCheck': 'যাচাই করেছি — এগিয়ে যান',
  'auth.verifyResend': 'যাচাই ইমেইল আবার পাঠান',
  'auth.verifySent': 'যাচাই ইমেইল পাঠানো হয়েছে। ইনবক্স ও স্প্যাম ফোল্ডার দেখুন।',
  'auth.verifyNotYet':
    'এখনো যাচাই হয়নি। ইমেইলের লিংকটি খুলে আবার এগিয়ে যান চাপুন।',
  'auth.verifySignOut': 'অন্য অ্যাকাউন্ট ব্যবহার করুন',
  'auth.verifyDelete': 'বরং এই অ্যাকাউন্ট মুছে ফেলুন',

  'dash.goodMorning': 'শুভ সকাল',
  'dash.goodAfternoon': 'শুভ বিকেল',
  'dash.goodEvening': 'শুভ সন্ধ্যা',
  'dash.cardNotesTitle': 'নোট: অনুভূতি, চিন্তা, আচরণ',
  'dash.cardNotesBody': '30 সেকেন্ডের ছোট চেকবক্স ও প্রশ্ন, অথবা পুরো CBT রেকর্ড।',
  'dash.cardPracticeTitle': 'অনুশীলন ও সিঙ্ক করা অডিও',
  'dash.cardPracticeBody':
    'গাইডেড অডিও — অডিওর সঙ্গে মিলিয়ে লেখা ও ধাপে ধাপে বলা নির্দেশনা।',
  'dash.cardChatTitle': 'AI সঙ্গীর সঙ্গে কথা বলুন',
  'dash.cardChatBody': 'ফ্রি AI মডেল (API কী লাগে না) + অফলাইন CBT গাইড।',
  'dash.cardReachTitle': 'কারো সঙ্গে যোগাযোগ করুন',
  'dash.cardReachBody': '1-ট্যাপে কল, WhatsApp, SMS, শেয়ার বা ইমেইল।',
  'dash.cardFaithTitle': 'উক্তি ও বিশ্বাস',
  'dash.cardFaithBodyOn':
    'প্রতি ঘণ্টায় অনুপ্রেরণামূলক নোট, সঙ্গে আপনার বেছে নেওয়া ধর্ম বা ভাবনার পথ।',
  'dash.cardFaithBodyOff':
    'প্রতি ঘণ্টায় অনুপ্রেরণামূলক নোট, সঙ্গে ঐচ্ছিক ধর্মীয় বা ধর্মনিরপেক্ষ ভাবনা যা আপনি নিজে বেছে নিতে পারেন।',
  'dash.cardEpisodesTitle': 'এপিসোড ট্র্যাকার',
  'dash.cardEpisodesBody': 'ধরন বুঝুন, প্যানিক অ্যাটাকের পর আত্মবিশ্বাস বাড়ান।',
  'dash.cardHospitalsTitle': 'কাছের হাসপাতাল',
  'dash.cardHospitalsBody': 'আপনার অবস্থানের কাছের জরুরি ক্লিনিক খুঁজুন।',
  'dash.cardLearnTitle': 'শেখার লাইব্রেরি',
  'dash.cardLearnBody': 'প্যানিক/উদ্বেগ নিয়ে নতুন গবেষণা আর সহজ ভাষায় CBT গাইড।',
  'dash.cardSettingsTitle': 'সেটিংস ও নিরাপত্তা পরিকল্পনা',
  'dash.cardSettingsBody': 'থিম, বিশ্বস্ত মানুষের নম্বর, API কী ও ডেটা এক্সপোর্ট।',
  'dash.toolbox': 'আমার টুলবক্স',
  'dash.toolboxEdit': 'সম্পাদনা',
  'dash.toolboxDone': 'হয়েছে',
  'empty.notesTitle': 'এখনও কোনো নোট নেই',
  'empty.notesBody':
    'এখানে এখনও কিছু নেই — প্রস্তুত মনে হলে আপনার প্রথম নোটটি লিখুন। কয়েকটি ট্যাপই যথেষ্ট।',
  'empty.notesCta': 'প্রথম নোট লিখুন',
  'empty.episodesTitle': 'এখনও কোনো এপিসোড লেখা হয়নি',
  'empty.episodesBody':
    'এখানে এখনও কিছু নেই — প্রস্তুত মনে হলে একটি এপিসোড লিখে রাখুন। প্রতিটি রেকর্ড সময়ের সাথে ধরন বুঝতে সাহায্য করে।',
  'empty.episodesCta': 'প্রথম এপিসোড লিখুন',
  'episodes.panicLogged': 'প্যানিক এপিসোড লেখা আছে',
  'episodes.notCounted':
    '{n}টি “প্যানিক নয় / নিশ্চিত নই” হিসেবে চিহ্নিত — প্যানিক হিসেবে গণনা হয় না।',
  'episodes.fromCheckin': 'দৈনিক চেক-ইন থেকে',
  'episodes.linkedCheckin': 'দৈনিক চেক-ইনের সঙ্গে যুক্ত',
  'episodes.todaySummary':
    'আজ: ট্র্যাকারে {panic}টি প্যানিক এপিসোড। দৈনিক চেক-ইনেও একই সংখ্যা দেখায় — দুই জায়গায় লিখলে দ্বিগুণ গণনা হয় না।',
  'episodes.checkinAlready':
    'আজকের চেক-ইনের প্যানিক ইতিমধ্যে এখানে লেখা আছে। আরেকটি এন্ট্রি লিখলে তা আলাদা এপিসোড হিসেবে যোগ হবে।',
  'dash.toolboxEmpty':
    'যে টুলগুলো সবচেয়ে বেশি ব্যবহার করেন সেগুলো পিন করুন, এক ট্যাপেই পাবেন।',
  'dash.toolboxPin': 'পিন',
  'dash.toolboxUnpin': 'আনপিন',
  'dash.toolboxUp': 'উপরে সরান',
  'dash.toolboxDown': 'নিচে সরান',
  'dash.toolboxAdd': 'টুলবক্সে একটি টুল যোগ করুন',
  'dash.toolboxFull': 'টুলবক্স ভর্তি (৬টি)। নতুন যোগ করতে একটি আনপিন করুন।',
  'dash.hiddenNotes': 'অনুপ্রেরণামূলক নোট লুকানো আছে।',
  'dash.showEncouragement': 'উৎসাহ দেখান',
  'dash.motivational': 'অনুপ্রেরণামূলক',
  'dash.next': 'পরেরটি',
  'dash.moodTitle': 'এই মুহূর্তে কেমন লাগছে?',
  'dash.moodCalm': 'শান্ত',
  'dash.moodOkay': 'ঠিক আছে',
  'dash.moodAnxious': 'উদ্বিগ্ন',
  'dash.moodTense': 'টেনশনে',
  'dash.moodLow': 'মন ভালো নেই',
  'dash.moodNoted': 'লিখে রাখা হলো। এখন যা অনুভব করছেন, তা এখানে থাকতে পারে।',
  'dash.moodPrivate':
    'ব্যক্তিগত চেক-ইন, শুধু আপনার অ্যাকাউন্টে সংরক্ষিত। কিছুই শেয়ার করা হয় না।',
  'dash.progress': 'আপনার অগ্রগতি',
  'dash.progressSub': 'আপনার চেষ্টার ছোট ছোট চিহ্ন।',
  'dash.metricPractices': 'অনুশীলন',
  'dash.metricNotes': 'নোট',
  'dash.metricLogged': 'লগ করা',
  'dash.metricStreak': 'টানা দিন',
  'dash.smallStep': 'আজকের জন্য একটি ছোট পদক্ষেপ',
  'dash.doneToday': 'আজ হয়ে গেছে',
  'dash.saving': 'সংরক্ষণ হচ্ছে…',
  'dash.markDone': 'হয়ে গেছে বলে চিহ্নিত করুন',
  'dash.smallStepNote':
    'উদ্বেগ থাকলেও একটি অর্থপূর্ণ কাজ করাই আত্মবিশ্বাস বাড়ার উপায়।',

  'dash.progressEmptyTitle': 'আপনার অগ্রগতি এখানেই বাড়বে',
  'dash.progressEmptyBody':
    'আপনার জায়গাটি ব্যবহারের সঙ্গে সঙ্গে অনুশীলন, নোট ও মৃদু ধারাবাহিকতা এখানে দেখা যাবে। পিছিয়ে থাকার কিছু নেই — একটি ছোট, সদয় পদক্ষেপ দিয়ে শুরু করুন।',
  'dash.quoteAuto': 'প্রতি ঘণ্টায় নিজে থেকে হালনাগাদ হয়',
  'dash.quoteIslamic': 'ইসলামিক',
  'dash.quoteFaithLink': 'পূর্ণ বিশ্বাস ও উক্তির জায়গা খুলুন →',
  'dash.today': 'আজ',
  'dash.todayMood': 'মেজাজ',
  'dash.todayCheckin': 'দৈনিক চেক-ইন',
  'dash.todaySleep': 'ঘুম',
  'dash.todayPractice': 'অনুশীলন',
  'dash.done': 'হয়েছে',
  'dash.notYet': 'এখনও হয়নি',
  'dash.moodScore': '{score}/10',
  'dash.sleepValue': '{hours} ঘণ্টা · {quality}',
  'dash.practiceCount': 'আজ {n}টি',
  'dash.loadingToday': 'আজকের তথ্য লোড হচ্ছে…',
  'dash.nextStep': 'একটি মৃদু পরের পদক্ষেপ',
  'dash.nextMood':
    'এখন যেই মুখটা মানায় সেটি বেছে নিন — দশ সেকেন্ড, ব্যাখ্যার কিছু নেই।',
  'dash.nextSleep': 'গত রাতের ঘুম লিখে রাখুন, মোটামুটি হলেই চলবে।',
  'dash.nextPractice': 'একটি ছোট অনুশীলনই যথেষ্ট। দুই মিনিটই অনেক।',
  'dash.nextCheckin': 'আজকের চেক-ইনে প্রায় দুই মিনিট লাগে, যখন প্রস্তুত হন।',
  'dash.nextDoneTitle': 'আজকের সব মৃদু কাজ হয়ে গেছে',
  'dash.nextDoneBody':
    'মেজাজ, ঘুম, অনুশীলন ও চেক-ইন — সব লেখা হয়েছে। বিশ্রাম নেওয়া যায়।',
  'dash.chooseMood': 'মেজাজ বেছে নিন',
  'dash.logSleep': 'ঘুম লিখুন',
  'dash.goPractice': 'অনুশীলন খুলুন',
  'dash.goCheckin': 'দৈনিক চেক-ইন খুলুন',
  'dash.pattern': 'আপনার গত ৭ দিন',
  'dash.weekActive': 'সক্রিয় দিন',
  'dash.weekCheckins': 'চেক-ইন',
  'dash.weekSleepAvg': 'গড় ঘুম',
  'dash.sleepNights': '{n, plural, other {# রাত}}',
  'dash.legendCheckin': 'চেক-ইনের দিন',
  'dash.legendActive': 'সক্রিয় দিন',
  'dash.legendNone': 'এখনও লেখা হয়নি',
  'dash.legendEpisodes': 'প্যানিক পর্ব',
  'dash.ofSeven': '৭ দিনের {n} দিন',
  'dash.welcomeTitle': 'স্বাগতম — ছোট করে শুরু করুন',
  'dash.welcomeBody':
    'এখনও কিছু লেখা হয়নি, আর পিছিয়ে থাকারও কিছু নেই। একটি মেজাজ ট্যাপ বা দুই মিনিটের চেক-ইনই পূর্ণ শুরু।',
  'dash.welcomeGuestBody':
    'আপনি অতিথি হিসেবে দেখছেন। আজকের চেক-ইন আপনার মেজাজ ও ধাঁচ শুধু এই ডিভাইসেই রাখে — অ্যাকাউন্ট লাগে না।',
  'dash.welcomeCta': 'আজকের চেক-ইন করুন',
  'dash.moodGuest':
    'মেজাজের মুখ অ্যাকাউন্টে সংরক্ষিত হয়। অতিথি হিসেবে আজকের চেক-ইন আপনার মেজাজ এই ডিভাইসেই রাখে।',
  'theme.legend': 'থিম',
  'theme.day': 'দিন — হালকা ও সতেজ',
  'theme.night': 'রাত — কম আলোর রঙ',
  'theme.read': 'পড়া — উষ্ণ কাগজের রঙ',
  'theme.ocean': 'সমুদ্রের কুয়াশা — ঠান্ডা নীল-সবুজ শান্তি',
  'theme.harbor': 'হারবার স্লেট — নরম উপকূলীয় শান্তি',
  'theme.sage': 'বনের সবুজ — নরম সবুজ ছায়া',
  'theme.sand': 'উষ্ণ বালি — শান্ত পাথুরে লিনেন',
  'theme.lavender': 'ল্যাভেন্ডার সন্ধ্যা — মৃদু বেগুনি সন্ধ্যা',
  'theme.rose': 'গোলাপ ভোর — নরম উষ্ণ সকাল',
  'theme.midnight': 'মধ্যরাত — গভীর নীল রাত',
  'theme.moss': 'মস রাত — গভীর পাইন নীরবতা',
  'theme.dusk': 'শান্ত সন্ধ্যা — মৃদু প্লাম রাত',
  'sleep.title': 'গত রাতের ঘুম',
  'sleep.sub':
    'ঘণ্টা ও মানের একটি ছোট নোট, শুধু আপনার অ্যাকাউন্টে ব্যক্তিগতভাবে থাকে। আজকের লেখা আজ যেকোনো সময় বদলাতে পারবেন।',
  'sleep.hours': 'ঘণ্টা',
  'sleep.quality': 'মান',
  'sleep.poor': 'খারাপ',
  'sleep.okay': 'ঠিক আছে',
  'sleep.good': 'ভালো',
  'sleep.great': 'দারুণ',
  'sleep.saving': 'সংরক্ষণ হচ্ছে…',
  'sleep.update': 'ঘুম হালনাগাদ করুন',
  'sleep.log': 'ঘুম লিখুন',
  'sleep.noted': 'লিখে রাখা হলো। ধন্যবাদ।',
  'sleep.hoursError': 'অনুগ্রহ করে ০ থেকে ২৪-এর মধ্যে ঘণ্টা লিখুন।',
  'sleep.saveError': 'সংরক্ষণ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
  'sleep.sideBySide': 'ঘুম ও মেজাজ, পাশাপাশি',
  'sleep.daysChoice': 'কত দিন দেখাবেন বেছে নিন',
  'sleep.days': '{n} দিন',
  'sleep.loading': 'আপনার ঘুমের লগ লোড হচ্ছে…',
  'sleep.caption':
    'গত {days} দিনের ঘুমের ঘণ্টা ও মান, একই দিনের মেজাজ চেক-ইনের পাশে। খালি ঘুম মানে সেই রাতে কোনো লেখা নেই।',
  'sleep.date': 'তারিখ',
  'sleep.sleep': 'ঘুম',
  'sleep.moodThatDay': 'সেই দিনের মেজাজ',
  'sleep.noEntry': 'ঘুমের লেখা নেই',
  'sleep.noMood': 'মেজাজ চেক-ইন নেই',
  'sleep.note':
    'এটি শুধু আপনার নিজের লেখার বর্ণনামূলক দৃশ্য — ঘুম কোনো নির্দিষ্ট মেজাজের কারণ, তা এটি দেখায় না।',
  'sleep.noteMore': ' লিখতে থাকুন; বেশি দিনের লেখা থাকলে ধাঁচ বোঝা সহজ হয়।',

  'panic.youAreHere': 'আপনি এখানে আছেন',
  'panic.youAreSafe': 'শুধু এই মুহূর্তটা পার করুন।',
  'panic.feelingPass':
    'এই অনুভূতিটা অস্বস্তিকর, তবে প্যানিকের ঢেউ সাধারণত কেটে যায়। লক্ষণ দেখে চিকিৎসা লাগবে কি না, এই অ্যাপ তা বলতে পারে না — বুকে ব্যথা, শ্বাস নিতে কষ্ট, মাথা ঘুরে অজ্ঞান হওয়ার মতো লাগলে, বা নিজেকে নিরাপদ মনে না হলে 999-এ কল করুন বা জরুরি চিকিৎসা নিন।',
  'panic.reachSomeone': 'কারো সঙ্গে যোগাযোগ করুন',
  'panic.close': 'প্যানিক মোড বন্ধ করুন',
  'worry.tab': 'দুশ্চিন্তার বেলুন',
  'worry.intro':
    'একটি দুশ্চিন্তা লিখুন, বা একটি বাক্য বেছে নিন, তারপর তাকে ভেসে যেতে দিন।',
  'worry.privacy':
    'আপনার দুশ্চিন্তা শুধু আপনার স্ক্রিনেই থাকে, কখনো সংরক্ষিত বা পাঠানো হয় না। শুধু ভেসে যাওয়া বেলুনের সংখ্যা আপনার অনুশীলনের ইতিহাসে থাকে।',
  'worry.inputLabel': 'আপনার দুশ্চিন্তা',
  'worry.placeholder': 'এখানে একটি দুশ্চিন্তা লিখুন…',
  'worry.presetsLabel': 'তৈরি বাক্য',
  'worry.preset1': 'বুক ধড়ফড় করছে',
  'worry.preset2': 'মনে হচ্ছে আমি নিয়ন্ত্রণ হারিয়ে ফেলছি',
  'worry.preset3': 'যদি কিছু খারাপ হয়ে যায়?',
  'worry.preset4': 'আমি ভাবনা থামাতে পারছি না',
  'worry.float': 'ভেসে যেতে দিন',
  'worry.floating': 'আপনার দুশ্চিন্তা ভেসে যাচ্ছে।',
  'worry.skyLabel': 'ভেসে যাওয়া দুশ্চিন্তা',
  'worry.hideWords': 'আমার লেখা লুকান',
  'worry.hideWordsHint':
    'বেলুনে আপনার লেখার বদলে শুধু একটি মেঘ ভাসবে, আর লেখার সময়ও তা ঢাকা থাকবে।',
  'garden.tab': 'শব্দের বাগান',
  'garden.intro':
    'একটি পাথরে ট্যাপ করে শুনুন। সব শব্দ একসঙ্গে মানিয়ে যায় — কোনো স্কোর নেই, ভুল করারও কিছু নেই।',
  'garden.stonesLabel': 'সুরের পাথর',
  'garden.keyboardHint': 'কীবোর্ড: পাথর বাজাতে 1–7 চাপুন।',
  'garden.stone': 'সুরের পাথর {n}',
  'garden.played': '{n} নম্বর সুর বাজল।',
  'garden.mute': 'শব্দ বন্ধ করুন',
  'garden.unmute': 'শব্দ চালু করুন',
  'garden.muted': 'শব্দ বন্ধ করা হয়েছে।',
  'garden.unmuted': 'শব্দ চালু হয়েছে।',
  'garden.listen': 'শুনুন',
  'garden.stopListening': 'শোনা বন্ধ করুন',
  'garden.listening': 'মৃদু সুর বাজছে। যেকোনো সময় থামাতে পারেন।',
  'garden.listeningStopped': 'শোনা বন্ধ হয়েছে।',
  'garden.privacy':
    'শব্দ বন্ধ/চালু আর শব্দের মাত্রার পছন্দ এই ডিভাইসে সংরক্ষিত থাকে, আর পাথর বাজানোর সংখ্যা আপনার অনুশীলনের ইতিহাসে থাকে। আর কিছু কোথাও পাঠানো হয় না।',
  'reset.intro':
    'প্যানিকের ঢেউয়ের জন্য একটি ছোট গাইডেড রিসেট। একবারে একটি ছোট ধাপ — যেটা সাহায্য করে না, সেটা বাদ দিন।',
  'reset.start': 'রিসেট শুরু করুন',
  'reset.privacy':
    'এটি আপনার স্ক্রিনেই থাকে। শেষ করলে শুধু একটি সংখ্যা আপনার অনুশীলনের ইতিহাসে থাকে — আর কিছু সংরক্ষিত বা পাঠানো হয় না।',
  'reset.stepOf': 'ধাপ {current} / {total}',
  'reset.shouldersTitle': 'কাঁধ নামিয়ে দিন',
  'reset.shouldersBody':
    'চোয়ালের টান ছেড়ে দিন। কাঁধ দুটো কান থেকে নিচে নামতে দিন। সাহায্য হলে হাত দুটো আলতো করে ঝাঁকিয়ে নিন।',
  'reset.breathTitle': 'তিনটি ধীর শ্বাস',
  'reset.breathBody':
    'বৃত্তটি অনুসরণ করুন, অথবা শুধু সংখ্যাগুলো। জোর করার কিছু নেই — সহজ, জোর ছাড়া শ্বাস।',
  'reset.breatheIn': 'শ্বাস নিন…',
  'reset.breatheOut': 'শ্বাস ছাড়ুন…',
  'reset.breathCount': 'শ্বাস {current} / {total}',
  'reset.pause': 'থামান',
  'reset.resume': 'আবার শুরু করুন',
  'reset.coldTitle': 'ঠান্ডা কিছু',
  'reset.coldBody':
    'মুখে ঠান্ডা পানির ঝাপটা দিন, অথবা ঠান্ডা কিছু ধরুন — বোতল, চামচ, ভেজা কাপড়। ঠান্ডা শরীরকে শান্ত হতে সাহায্য করতে পারে।',
  'reset.coldOptional': 'সম্পূর্ণ ঐচ্ছিক। এখন ঠান্ডা ভালো না লাগলে বাদ দিন।',
  'reset.feetTitle': 'পা মেঝেতে',
  'reset.feetBody':
    'দুই পা মেঝেতে সমান করে চাপ দিন। মাটি আপনাকে ধরে রেখেছে, অনুভব করুন। এবার চারপাশে তাকিয়ে দেখতে পাওয়া একটি রঙের নাম বলুন।',
  'reset.doneTitle': 'আপনি পেরেছেন',
  'reset.doneBody':
    'আপনি এখানে, এই মুহূর্তে আছেন। এই ঢেউ সাধারণত সময়ের সঙ্গে কমে। বসে থাকুন, পারলে একটু পানি খান। উদ্বেগজনক শারীরিক লক্ষণ থাকলে বা অনিরাপদ বোধ করলে প্রথমে 999-এ কল করুন।',
  'reset.next': 'পরেরটি',
  'reset.back': 'পেছনে',
  'reset.skip': 'এই ধাপ বাদ দিন',
  'reset.exit': 'বেরিয়ে যান',
  'reset.restart': 'আবার করুন',
  'reset.tab': 'এক মিনিটের রিসেট',
  'games.calmNow': 'এখনই মন শান্ত করা দরকার',
  'games.calmNowHint': 'এক ট্যাপে: ধাপে ধাপে ছোট গাইডেড রিসেট।',
  'panic.tabAll': 'মন শান্ত করার সব টুল',
  'panic.tabBreathing': 'শ্বাস-প্রশ্বাস',
  'panic.tabGames': 'ইন্টারঅ্যাক্টিভ খেলা',
  'panic.tabGrounding': '5-4-3-2-1 গ্রাউন্ডিং',
  'panic.breathingGuide': 'শ্বাসের গাইড',
  'panic.breathingIntro':
    'ঐচ্ছিক: একটি ধাঁচ বেছে বৃত্তটি অনুসরণ করুন। জোর করার কিছু নেই — শ্বাসে মন দিতে অসুবিধা হলে এটি বাদ দিন।',
  'panic.patternCalm': 'শান্ত 4–6',
  'panic.patternBox': 'বক্স 4–4–4–4',
  'panic.patternRelax': 'রিল্যাক্স 4–7–8',
  'panic.patternCoherent': 'সমন্বিত 5.5–5.5',
  'panic.patternTriangle': 'ত্রিভুজ 4–4–4',
  'panic.startBreathing': 'শ্বাসের গাইড শুরু করুন',
  'panic.breatheIn': 'শ্বাস নিন',
  'panic.hold': 'ধরে রাখুন',
  'panic.breatheOut': 'শ্বাস ছাড়ুন',
  'panic.rest': 'বিশ্রাম',
  'panic.stop': 'থামুন',
  'panic.inWord': 'ভেতরে',
  'panic.holdWord': 'ধরে',
  'panic.outWord': 'বাইরে',
  'panic.restWord': 'বিশ্রাম',
  'panic.breath': 'শ্বাস',
  'panic.breaths': 'শ্বাস',
  'panic.easyUnforced': 'সহজ, জোর ছাড়া',
  'panic.groundingTitle': 'গ্রাউন্ডিং: 5-4-3-2-1',
  'panic.atYourPace': 'আপনার গতিতে',
  'panic.guided60': '60-সেকেন্ডের গাইডেড',
  'panic.promptSee': 'আপনার চারপাশে দেখতে পাওয়া 5টি জিনিসে ট্যাপ করুন।',
  'panic.promptFeel':
    'অনুভব করতে পারা 4টি জিনিসে ট্যাপ করুন (কাপড়, চেয়ার, বাতাস, মেঝে)।',
  'panic.promptHear': 'এই মুহূর্তে শুনতে পাওয়া 3টি শব্দে ট্যাপ করুন।',
  'panic.promptSmell':
    'গন্ধ পাওয়া 2টি জিনিসে ট্যাপ করুন (অথবা তাজা বাতাস লক্ষ করুন)।',
  'panic.promptTaste': 'স্বাদ পাওয়া 1টি জিনিসে ট্যাপ করুন (অথবা পানি খান)।',
  'panic.tapCircles':
    'একটি লক্ষ করলেই প্রতিটি বৃত্তে ট্যাপ করুন ({done}/{total})। তাড়া নেই।',
  'panic.wellDone': 'খুব ভালো।',
  'panic.hereMoment':
    'আপনি এখানে, এই মুহূর্তে আছেন। এই ঢেউ সাধারণত সময়ের সঙ্গে কমে।',
  'panic.doAgain': 'আবার করুন',
  'panic.back': 'পেছনে',
  'panic.next': 'পরেরটি',
  'panic.finish': 'শেষ করুন',
  'panic.gamesTitle': 'ইন্টারঅ্যাক্টিভ মন শান্ত করার খেলা',
  'panic.copingCard': 'আমার সামলে ওঠার কার্ড',
  'panic.edit': 'সম্পাদনা',
  'panic.cancel': 'বাতিল',
  'panic.writeCalm': 'শান্ত থাকলে এটি লিখুন, দরকার হলে পড়ুন।',
  'panic.saveCoping': 'সামলে ওঠার কার্ড সেভ করুন',
  'panic.saving': 'সংরক্ষণ হচ্ছে…',
  'panic.letItBe': 'এটিকে থাকতে দিন',
  'panic.letItBeBody':
    'এই অনুভূতির সঙ্গে লড়াই করতে বা এটিকে মুছে ফেলতে হবে না। ঢেউয়ের মতো এটিকে উপস্থিত থাকতে দিন। একটি ছোট, নিরাপদ কাজ করে যান — বসুন, পানি খান, মেঝেতে পায়ের অনুভূতি নিন।',
  'panic.logNote':
    'কেটে গেলে, কী ঘটেছিল তা লিখে রাখলে প্রমাণ তৈরি হয় যে আপনি এটি পেরিয়ে এসেছেন।',
  'panic.logEpisode': 'এই এপিসোড লগ করুন',
  'panic.guestNote':
    'অতিথি মোড: শান্ত করার টুল অ্যাকাউন্ট ছাড়াই কাজ করে। অতিথি হিসেবে যা সংরক্ষণ করবেন তা এই ডিভাইসেই থাকবে।',
  'panic.reachOutTitle': 'এখনই একজন মানুষের সাহায্য দরকার?',
  'panic.reachOutBody':
    'সরাসরি বিপদে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা খোলা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)। সাহায্য চাইতে অ্যাকাউন্ট লাগবে না — অথবা নিচে বিশ্বস্ত কারো কাছে পৌঁছান।',
  'panic.call999': '999 নম্বরে কল করুন (জরুরি)',
  'panic.reachOutBodySignedIn':
    'সরাসরি বিপদে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা খোলা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)। অথবা নিচে বিশ্বস্ত কারো কাছে পৌঁছান।',
  'panic.callKaan':
    'কান পেতে রই 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)',
  'error.eyebrow': 'কিছু একটা ভুল হয়েছে',
  'error.title': 'অ্যাপে অপ্রত্যাশিত একটি সমস্যা হয়েছে',
  'error.body':
    'আপনার তথ্য নিরাপদ আছে। অ্যাপটি আবার লোড করতে পারেন, অথবা আগে এখানে কিছুক্ষণ শান্ত জায়গায় থাকতে পারেন।',
  'error.reload': 'অ্যাপ আবার লোড করুন',
  'error.calm': 'শান্ত জায়গা খুলুন',
  'error.calmTitle': 'এখানেই একটি শান্ত মুহূর্ত',
  'error.calmBody':
    'কাঁধ নামিয়ে দিন, চোয়ালের টান ছেড়ে দিন। ৪ সেকেন্ড ধরে আলতো করে শ্বাস নিন, তারপর ৬ সেকেন্ডে শ্বাস ছেড়ে দিন। চারপাশে দেখতে পাওয়া ৩টি স্থির জিনিসের নাম বলুন। অনিরাপদ বোধ করলে বা শারীরিক লক্ষণ নিয়ে দুশ্চিন্তা হলে 999 নম্বরে কল করুন।',
  'error.call999': '999 নম্বরে কল করুন (জরুরি)',
  'offline.body':
    'আপনি অফলাইনে আছেন। শান্ত জায়গা, শ্বাস-প্রশ্বাস, গ্রাউন্ডিং, গেম ও হেল্পলাইন চলবে। নিরাপত্তা পরিকল্পনা বা চ্যাট প্রথমবার খুলতে সংযোগ লাগতে পারে। অনলাইনে ফিরলে সিঙ্ক আবার চলবে।',
  'offline.dismiss': 'অফলাইন বার্তা বন্ধ করুন',
  'footer.navLabel': 'ফুটার',
  'footer.builtWith': '❤️ দিয়ে বানানো —',
  'chat.unsavedTitle': 'এই উত্তরটি সংরক্ষণ করা যায়নি',
  'chat.unsavedBody':
    'হারিয়ে না যায় বলে এটি এখানেই দেখানো হচ্ছে। সংযোগ দেখে আবার সংরক্ষণের চেষ্টা করুন — বার্তাটি আবার পাঠাতে হবে না।',
  'chat.retrySave': 'আবার সংরক্ষণের চেষ্টা করুন',
  'chat.savingReply': 'সংরক্ষণ হচ্ছে…',

  'admin.roleAdmin': 'অ্যাডমিন',
  'admin.roleModerator': 'মডারেটর',
  'admin.roleBadgeLabel': 'আপনার ভূমিকা: {role}',
  'admin.checkingRole': 'আপনার প্রবেশাধিকার যাচাই করা হচ্ছে…',
  'admin.kickerAdmin': 'মালিকের কনসোল · যাচাই করা সেশন',
  'admin.kickerModerator': 'মডারেটর কনসোল · যাচাই করা সেশন',
  'admin.subModerator':
    'অনুশীলন, শেখা, বিশ্বাস ও অনুপ্রেরণা বিভাগের লাইভ নোটের জন্য মডারেটর ড্যাশবোর্ড। সদস্য ডিরেক্টরি ও কার্যকলাপ মডারেটররা দেখতে পারেন না।',
  'admin.gateExplain':
    'অ্যাডমিন মালিকের GitHub অ্যাকাউন্ট অথবা যাচাই করা মালিকের ইমেইল দিয়ে সাইন ইন করেন। মডারেটর অ্যাডমিনের নিয়োগ দেওয়া যাচাই করা ইমেইল দিয়ে সাইন ইন করে /admin খুলবেন।',
  'admin.restrictedKicker': 'সীমিত · মালিকের কনসোল',
  'admin.secretTitle': 'গোপন অ্যাডমিন প্রবেশ',
  'admin.accessDenied': 'বর্তমান সেশনের প্রবেশাধিকার নেই',
  'admin.verificationPending': 'আরও একটি নিরাপত্তা যাচাই বাকি',
  'admin.verificationPendingBody':
    'আপনার Firebase অ্যাকাউন্টের ইমেইল এখনো যাচাই করা নেই। অ্যাডমিন নিয়ন্ত্রণ খুলতে ইমেইল দিয়ে একবার যাচাই করুন (অথবা GitHub দিয়ে সাইন ইন করুন)।',
  'admin.sendVerification': 'যাচাই লিংক পাঠান',
  'admin.checkVerification': 'যাচাই দেখুন',
  'admin.connecting': 'সংযোগ হচ্ছে…',
  'admin.continueGithub': 'GitHub দিয়ে চালিয়ে যান',
  'admin.githubRedirect':
    'পরিবর্তে GitHub রিডাইরেক্ট ব্যবহার করুন (পপআপ বন্ধ থাকলে)',
  'admin.firebaseEmail': 'Firebase অ্যাকাউন্টের ইমেইল',
  'admin.firebasePassword': 'পাসওয়ার্ড',
  'admin.firebaseSignIn': 'Firebase দিয়ে সাইন ইন',
  'admin.signInFirebaseEmail': 'Firebase ইমেইল দিয়ে সাইন ইন',
  'admin.signOut': 'বর্তমান অ্যাকাউন্ট থেকে সাইন আউট',
  'admin.backToApp': 'Panic Support-এ ফিরুন',
  'admin.searchUsers': 'সদস্য খুঁজুন',
  'admin.sortUsers': 'সদস্য সাজান',
  'admin.searchUsersPlaceholder': 'নাম, ইমেইল, প্রোভাইডার বা UID দিয়ে খুঁজুন…',
  'admin.showingMembers': '{total} জন সদস্যের মধ্যে {shown} জন দেখানো হচ্ছে।',
  'admin.noMatchingMembers': 'মিলছে এমন কোনো সদস্য নেই',
  'admin.membersAppear':
    'সদস্যরা সাইন ইন করে অ্যাপ খুললে তাদের অ্যাকাউন্ট এখানে স্বয়ংক্রিয়ভাবে দেখা যাবে।',
  'admin.unauthorizedExplain':
    'এই অ্যাকাউন্টটি এখনো অ্যাডমিন বা মডারেটর নয়। অ্যাডমিন আপনাকে মডারেটর হিসেবে নিয়োগ দিয়ে থাকলে ঠিক সেই যাচাই করা ইমেইল দিয়ে সাইন ইন করে আবার /admin খুলুন।',
  'admin.rulesBanner':
    'মডারেটর প্রবেশের জন্য Firebase Console-এ নতুন Firestore নিয়ম প্রকাশ করা দরকার। অ্যাডমিনের প্রবেশ এখনো কাজ করবে; নিয়ম প্রকাশ হলেই মডারেটর সাইন ইন কাজ করবে।',
  'admin.roleCheckFailed':
    'এখন আপনার প্রবেশাধিকার যাচাই করা যায়নি। সংযোগ দেখে আবার লোড করুন।',
  'admin.moderatorsTab': 'মডারেটর',
  'admin.moderatorsTitle': 'মডারেটর',
  'admin.moderatorsSub':
    'মডারেটররা মেয়াদ শেষ না হওয়া পর্যন্ত সাইটের নোট পরিচালনা করতে পারেন। তারা সদস্য ডিরেক্টরি দেখতে পারেন না। শুধু অ্যাডমিনই মডারেটর নিয়োগ বা অপসারণ করতে পারেন।',
  'admin.moderatorsCannotManage':
    'মডারেটররা মডারেটর পরিচালনা করতে পারেন না। কাউকে যোগ বা অপসারণ করতে হলে অ্যাডমিনকে বলুন।',
  'admin.addModerator': 'মডারেটর যোগ করুন',
  'admin.moderatorEmailLabel': 'মডারেটরের ইমেইল',
  'admin.moderatorEmailPlaceholder': 'name@example.com',
  'admin.appoint': 'মডারেটর নিয়োগ দিন',
  'admin.appointing': 'নিয়োগ দেওয়া হচ্ছে…',
  'admin.appointHint':
    'তিনি যে ইমেইল দিয়ে সাইন ইন করবেন ঠিক সেই ইমেইলটি ব্যবহার করুন। এটি তার অ্যাকাউন্টে যাচাই করা ইমেইল হতে হবে।',
  'admin.invalidEmail': 'সঠিক ইমেইল ঠিকানা লিখুন।',
  'admin.ownerEmailError': 'এটি মালিকের ইমেইল — মালিক ইতিমধ্যেই অ্যাডমিন।',
  'admin.alreadyModerator': '{email} ইতিমধ্যেই মডারেটর।',
  'admin.appointed':
    '{email} এখন মডারেটর। তিনি সেই যাচাই করা ইমেইল দিয়ে সাইন ইন করে /admin খুলতে পারবেন।',
  'admin.appointFailed': 'এই মডারেটরকে নিয়োগ দেওয়া যায়নি। আবার চেষ্টা করুন।',
  'admin.noModerators': 'এখনো কোনো মডারেটর নেই',
  'admin.noModeratorsBody':
    'উপরে ইমেইল দিয়ে যোগ করুন, অথবা ব্যবহারকারী ট্যাব থেকে একজন সদস্যকে নিয়োগ দিন।',
  'admin.appointedOn': 'নিয়োগ: {date}',
  'admin.removeModerator': 'অপসারণ করুন',
  'admin.removeModeratorConfirm':
    '{email}-কে মডারেটর থেকে অপসারণ করবেন? তিনি সঙ্গে সঙ্গে মডারেটর প্রবেশাধিকার হারাবেন।',
  'admin.confirmRemove': 'অপসারণ নিশ্চিত করুন',
  'admin.cancel': 'বাতিল',
  'admin.removed': '{email} আর মডারেটর নন।',
  'admin.removeFailed': 'এই মডারেটরকে অপসারণ করা যায়নি। আবার চেষ্টা করুন।',
  'admin.moderatorsLoadFailed': 'মডারেটর তালিকা লোড করা যায়নি।',
  'admin.appointFromDirectory': 'মডারেটর হিসেবে নিয়োগ দিন',
  'admin.moderatorBadge': 'মডারেটর',
  'admin.directoryReadOnly': 'সদস্য ডিরেক্টরি শুধু মালিক অ্যাডমিন দেখতে পারেন।',
  'admin.sortRecent': 'সাজান: নতুন সদস্য আগে',
  'admin.sortName': 'সাজান: নাম (A–Z)',
  'admin.sortActivity': 'সাজান: সবচেয়ে বেশি কার্যকলাপ',
  'admin.showDetails': 'বিস্তারিত দেখান',
  'admin.hideDetails': 'বিস্তারিত লুকান',
  'admin.detailProvider': 'সাইন-ইন প্রোভাইডার',
  'admin.detailJoined': 'যোগ দিয়েছেন',
  'admin.detailLastActive': 'সর্বশেষ সক্রিয়',
  'admin.detailEmail': 'ইমেইল',
  'admin.detailUid': 'ব্যবহারকারী আইডি',
  'admin.unknown': 'অজানা',
  'admin.statPractices': 'অনুশীলন সেশন',
  'admin.statMoods': 'মেজাজ চেক-ইন',
  'admin.statThoughts': 'ভাবনা / CBT এন্ট্রি',
  'admin.statEpisodes': 'প্যানিক এপিসোড',
  'admin.statSleep': 'ঘুমের লগ',
  'admin.statFaith': 'বিশ্বাসের নোট',
  'admin.statReflections': 'প্রতিফলন',
  'admin.contentSearchLabel': 'নোট খুঁজুন',
  'admin.contentSearchPlaceholder': 'শিরোনাম, লেখা বা রেফারেন্স খুঁজুন…',
  'admin.contentStatusLabel': 'অবস্থা অনুযায়ী ছাঁকুন',
  'admin.contentAll': 'সব অবস্থা',
  'admin.contentPublished': 'প্রকাশিত',
  'admin.contentDraft': 'খসড়া / লুকানো',
  'admin.contentShowing': '{total}টি নোটের মধ্যে {shown}টি দেখানো হচ্ছে।',
  'admin.noContentMatch': 'এই ছাঁকনির সঙ্গে কোনো নোট মেলেনি',
  'admin.noContentMatchBody': 'অন্য বিভাগ, অবস্থা বা খোঁজার শব্দ চেষ্টা করুন।',
};

const STRINGS: Record<Language, Partial<Record<StringKey, string>>> = {
  en,
  bn,
};

export function translate(
  language: LanguageChoice,
  key: StringKey,
  vars?: Record<string, string | number>,
): string {
  // Roman Bangla: curated key → Roman, then Bangla script, then English,
  // never a raw key. Out-of-scope keys stay in Bangla script on purpose.
  // Latin digits are used (base 'en') so no Bengali-script digits leak.
  if (language === 'bn-Latn') {
    const roman = romanKey(key, bn[key] ?? '', en[key] ?? '');
    const text = roman ?? bn[key] ?? en[key] ?? key;
    return formatMessage(text, vars, 'en');
  }
  // Untranslated strings fall back to English, never to a raw key.
  const text = STRINGS[language][key] ?? en[key] ?? key;
  return formatMessage(text, vars, language);
}

interface LanguageValue {
  /** Base rendering language (English for Roman Bangla — Latin digits). */
  language: Language;
  /** The full choice the user made: 'en' | 'bn' | 'bn-Latn'. */
  languageChoice: LanguageChoice;
  /** True when Roman Bangla is selected. */
  roman: boolean;
  setLanguage: (choice: LanguageChoice) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  /** Inline pair for strings outside the core dictionary: tr('Save', 'সংরক্ষণ করুন'). */
  tr: (en: string, bn: string) => string;
}

const LanguageContext = createContext<LanguageValue | null>(null);

export function readStoredChoice(): LanguageChoice {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isSupportedLanguage(stored) ? stored : 'en';
  } catch {
    return 'en';
  }
}

/** Base language from the stored choice (Roman Bangla → 'en'). */
export function readStoredLanguage(): Language {
  return baseLanguage(readStoredChoice());
}

function storeLanguage(choice: LanguageChoice) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, choice);
  } catch {
    // Storage unavailable: the in-memory choice still applies this session.
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [choice, setChoiceState] = useState<LanguageChoice>(readStoredChoice);
  const language = baseLanguage(choice);
  const roman = choice === 'bn-Latn';
  setRomanBanglaActive(roman);
  const choiceRef = useRef(choice);
  choiceRef.current = choice;
  // Bumped after the lazy Roman Bangla module finishes loading so every
  // consumer re-renders with Roman text instead of the script fallback.
  const [romanVersion, setRomanVersion] = useState(0);
  // Bumped on every explicit local pick. The account pull below must
  // never overwrite a choice the user just made while it was loading.
  const localChoiceRef = useRef(0);

  useEffect(() => {
    document.documentElement.lang = choice === 'bn-Latn' ? 'bn-Latn' : language;
    document.documentElement.dir = directionForLanguage(choice);
    document.documentElement.dataset.language = choice;
  }, [choice, language]);

  // Lazy-load the Roman Bangla chunk only when that language is active.
  useEffect(() => {
    if (choice !== 'bn-Latn' || hasRomanResolver()) return;
    let active = true;
    void ensureRomanResolver()
      .then(() => {
        if (active) setRomanVersion((version) => version + 1);
      })
      .catch(() => {
        // Load failed (offline first visit): keep the Bangla-script fallback.
      });
    return () => {
      active = false;
    };
  }, [choice]);

  // Cross-tab sync: a language change in another tab applies here
  // immediately (the other tab already handled account sync, so this
  // only mirrors the stored choice — 'en' | 'bn' | 'bn-Latn').
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== LANGUAGE_STORAGE_KEY) return;
      localChoiceRef.current += 1;
      setChoiceState(readStoredChoice());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Pull the account-synced choice when signing in on a new device.
  useEffect(() => {
    if (!uid) return;
    let active = true;
    const choiceAtStart = localChoiceRef.current;
    void import('../lib/db')
      .then(({ getUserDoc }) =>
        getUserDoc<{ language?: string }>(uid, 'settings', 'language'),
      )
      .then((doc) => {
        if (!active || localChoiceRef.current !== choiceAtStart) return;
        const stored = doc?.language;
        if (isSupportedLanguage(stored)) {
          storeLanguage(stored);
          setChoiceState(stored);
        }
      })
      .catch(() => {
        // Offline or rules not deployed yet: keep the device choice.
      });
    return () => {
      active = false;
    };
  }, [uid]);

  const setLanguage = useCallback(
    (next: LanguageChoice) => {
      localChoiceRef.current += 1;
      storeLanguage(next);
      setChoiceState(next);
      if (uid) {
        void import('../lib/db')
          .then(({ setUserDoc }) =>
            setUserDoc(uid, 'settings', 'language', { language: next }),
          )
          .catch(() => {
            // Device choice already saved; sync retries on next change.
          });
      }
    },
    [uid],
  );

  const t = useCallback(
    (key: StringKey, vars?: Record<string, string | number>) =>
      translate(choiceRef.current, key, vars),
    // Re-create when the choice (or the lazy Roman chunk) changes so
    // consumers re-render with new text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [choice, romanVersion],
  );

  const tr = useCallback(
    (enText: string, bnText: string) => {
      if (roman) {
        return romanInline(enText, bnText);
      }
      return language === 'bn' ? bnText : enText;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roman, language, romanVersion],
  );

  return (
    <LanguageContext.Provider
      value={{ language, languageChoice: choice, roman, setLanguage, t, tr }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageValue {
  const value = useContext(LanguageContext);
  if (value) return value;
  // Safe fallback for isolated renders/tests: English, with the device
  // choice still recorded if changed.
  const choice = readStoredChoice();
  const language = baseLanguage(choice);
  const roman = choice === 'bn-Latn';
  setRomanBanglaActive(roman);
  return {
    language,
    languageChoice: choice,
    roman,
    setLanguage: storeLanguage,
    t: (key, vars) => translate(choice, key, vars),
    tr: (enText, bnText) => {
      if (roman) {
        return romanInline(enText, bnText);
      }
      return language === 'bn' ? bnText : enText;
    },
  };
}
