/**
 * Entry screen for logged-out users: sign in, create account, reset password.
 */
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Card, Field, LogoMark, PrimaryButton, SafetyNote } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import { CrisisPillStrip } from './CrisisPills';
import AppFooter from './AppFooter';
import { readAuthPersistenceChoice } from '../lib/authPersistence';
import { isProfessionalRole, type UserRole } from '../lib/roleProfile';

type Mode = 'signin' | 'signup' | 'reset';

export default function AuthScreen({
  startupError,
  onGuestHelp,
  onContinueAsGuest,
  onBackToGuest,
}: {
  startupError?: string | null;
  /** Opens guest Panic Mode — calming tools without an account. */
  onGuestHelp?: () => void;
  /** Enters the full guest shell (practice, games, helplines, hospitals,
   * learning, chat, contacts, basic settings) without an account. */
  onContinueAsGuest?: () => void;
  /** Shown when a guest opened sign-in from inside the app. */
  onBackToGuest?: () => void;
}) {
  const { signIn, signUp, resetPassword, signInWithGoogle } = useAuth();
  const { t, tr } = useLanguage();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  // Sign-up only: who this account joins as. Sign-in has no role
  // choice — an existing account's stored role decides its home.
  const [role, setRole] = useState<UserRole>('patient');
  const [specialty, setSpecialty] = useState('');
  const [qualification, setQualification] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Remember-me (LOCAL persistence) vs shared-device (SESSION only).
  // Defaults to this device's last choice; never gates guest help.
  const [rememberMe, setRememberMe] = useState(
    () => readAuthPersistenceChoice() !== 'session',
  );

  const changeMode = (next: Mode) => {
    // Never carry a revealed password across auth modes.
    setShowPassword(false);
    setMode(next);
  };

  const professional = isProfessionalRole(role);

  /** Doctor/psychologist sign-up needs the details verification checks. */
  const professionalFieldsMissing = () =>
    professional && (!specialty.trim() || !qualification.trim());

  const professionalFieldsError = () =>
    tr(
      'Please add your specialty and qualification — the app owner checks them before your account can be shown as verified.',
      'অনুগ্রহ করে আপনার বিশেষত্ব ও যোগ্যতা লিখুন — আপনার অ্যাকাউন্ট যাচাইকৃত হিসেবে দেখানোর আগে অ্যাপের মালিক এগুলো যাচাই করবেন।',
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (mode === 'signup' && !nickname.trim()) {
      setError(t('auth.nameRequired'));
      return;
    }
    if (mode === 'signup' && professionalFieldsMissing()) {
      setError(professionalFieldsError());
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin')
        await signIn(email.trim(), password, { rememberMe });
      else if (mode === 'signup')
        await signUp(email.trim(), password, nickname.trim(), {
          rememberMe,
          role,
          specialty: specialty.trim(),
          qualification: qualification.trim(),
        });
      else {
        await resetPassword(email.trim());
        setInfo(t('auth.resetSent'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setError('');
    setInfo('');
    // In sign-up mode the chosen role rides along (stored as the
    // pending intent across the redirect); sign-in mode sends no
    // role, so an existing account keeps its stored one.
    if (mode === 'signup' && professionalFieldsMissing()) {
      setError(professionalFieldsError());
      return;
    }
    setBusy(true);
    try {
      await signInWithGoogle(
        mode === 'signup'
          ? {
              rememberMe,
              role,
              specialty: specialty.trim(),
              qualification: qualification.trim(),
            }
          : { rememberMe },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.somethingWrong'));
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<Mode, string> = {
    signin: t('auth.welcomeBack'),
    signup: t('auth.createSpace'),
    reset: t('auth.resetTitle'),
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="min-h-[calc(100dvh-3.75rem)] flex flex-col items-center justify-center px-5 py-6 outline-none sm:py-12"
    >
      <div className="w-full max-w-sm rise-in">
        <div className="text-center mb-3.5">
          <div className="flex justify-center mb-3">
            <LogoMark size="lg" />
          </div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-glow-300 mb-2 font-medium">
            {t('auth.tagline')}
          </p>
          <h1 className="font-display text-3xl text-mist-50 font-medium">
            Panic Support
          </h1>
          <p className="text-mist-500 mt-3 text-sm leading-relaxed">
            {t('auth.subtitle')}
          </p>
        </div>

        <CrisisPillStrip className="mb-3.5" />

        {onGuestHelp && (
          <button
            type="button"
            onClick={onGuestHelp}
            className="mb-3 w-full text-balance rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3.5 text-sm font-medium text-glow-300 transition hover:bg-glow-400/20"
          >
            {t('auth.guestHelp')}
          </button>
        )}

        {onContinueAsGuest && (
          <>
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="mb-2 w-full text-balance rounded-2xl border border-night-700/70 bg-night-900/60 px-4 py-3.5 text-sm font-medium text-mist-100 transition hover:bg-night-850"
            >
              {tr(
                'Continue as guest — no account needed',
                'অতিথি হিসেবে চালিয়ে যান — অ্যাকাউন্ট লাগবে না',
              )}
            </button>
            <p className="mb-5 text-center text-xs leading-relaxed text-mist-500">
              {tr(
                'As a guest you can use Panic Mode, Joya and Joy (AI companions), breathing and grounding, calm games, helplines and hospitals, learning, chat, check-ins, your own contacts and basic settings. Anything you save stays on this device.',
                'অতিথি হিসেবে Panic Mode, জয়া ও জয় (এআই সঙ্গী), শ্বাস-প্রশ্বাস ও গ্রাউন্ডিং, শান্ত করার খেলা, হেল্পলাইন ও হাসপাতাল, শেখা, চ্যাট, চেক-ইন, নিজের কন্টাক্ট এবং সাধারণ সেটিংস ব্যবহার করতে পারবেন। যা সংরক্ষণ করবেন তা এই ডিভাইসেই থাকবে।',
              )}
            </p>
          </>
        )}

        <Card className="bg-glow-500/5">
          <h2 className="font-display text-xl text-mist-50 mb-5">
            {titles[mode]}
          </h2>
          {startupError && (
            <div
              role="alert"
              className="text-sm text-rosesoft-300 bg-rosesoft-300/10 border border-rosesoft-300/25 rounded-2xl px-3.5 py-2.5 mb-4"
            >
              <p>{startupError}</p>
              <button
                type="button"
                className="inline-flex min-h-11 items-center underline underline-offset-2"
                onClick={() => window.location.reload()}
              >
                {t('auth.reload')}
              </button>
            </div>
          )}
          <form onSubmit={submit}>
            <Field label={t('auth.email')}>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                enterKeyHint={mode === 'reset' ? 'send' : 'next'}
              />
            </Field>
            {mode === 'signup' && (
              <Field label={t('auth.yourName')}>
                <input
                  type="text"
                  required
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder={t('auth.namePlaceholder')}
                  autoComplete="name"
                  enterKeyHint="next"
                />
              </Field>
            )}
            {mode === 'signup' && (
              <fieldset className="mb-4">
                <legend className="mb-1.5 text-sm font-medium text-mist-300">
                  {tr('I am joining as', 'আমি যোগ দিচ্ছি')}
                </legend>
                <div className="grid gap-2">
                  {(
                    [
                      {
                        value: 'patient',
                        label: tr('Patient', 'রোগী'),
                        hint: tr(
                          'For your own calm, check-ins and support.',
                          'আপনার নিজের শান্তি, চেক-ইন ও সহায়তার জন্য।',
                        ),
                      },
                      {
                        value: 'doctor',
                        label: tr('Doctor', 'চিকিৎসক'),
                        hint: tr(
                          'You are a medical doctor supporting this community.',
                          'আপনি একজন চিকিৎসক, এই কমিউনিটিকে সহায়তা করছেন।',
                        ),
                      },
                      {
                        value: 'psychologist',
                        label: tr('Psychologist', 'মনোবিজ্ঞানী'),
                        hint: tr(
                          'You are a psychologist supporting this community.',
                          'আপনি একজন মনোবিজ্ঞানী, এই কমিউনিটিকে সহায়তা করছেন।',
                        ),
                      },
                    ] as const
                  ).map((option) => (
                    <label
                      key={option.value}
                      className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-2xl border px-3.5 py-3 transition ${
                        role === option.value
                          ? 'border-glow-400/60 bg-glow-400/10'
                          : 'border-night-700/70 bg-night-900/60 hover:bg-night-850'
                      }`}
                    >
                      <input
                        type="radio"
                        name="signup-role"
                        value={option.value}
                        checked={role === option.value}
                        onChange={() => setRole(option.value)}
                        className="mt-0.5 h-5 w-5 shrink-0"
                      />
                      <span>
                        <span className="block text-sm font-medium text-mist-50">
                          {option.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-mist-500">
                          {option.hint}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {mode === 'signup' && professional && (
              <>
                <Field
                  label={tr('Specialty', 'বিশেষত্ব')}
                  hint={tr(
                    'For example: Psychiatry, Clinical psychology.',
                    'যেমন: মনোরোগবিদ্যা, ক্লিনিক্যাল মনোবিজ্ঞান।',
                  )}
                >
                  <input
                    type="text"
                    required
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    autoComplete="organization-title"
                    enterKeyHint="next"
                  />
                </Field>
                <Field
                  label={tr('Qualification', 'যোগ্যতা')}
                  hint={tr(
                    'For example: MBBS, FCPS; or MSc in Clinical Psychology.',
                    'যেমন: MBBS, FCPS; অথবা ক্লিনিক্যাল মনোবিজ্ঞানে MSc।',
                  )}
                >
                  <input
                    type="text"
                    required
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value)}
                    enterKeyHint="next"
                  />
                </Field>
                <p
                  role="status"
                  className="mb-4 rounded-2xl border border-glow-400/30 bg-glow-400/10 px-3.5 py-2.5 text-sm leading-relaxed text-mist-100"
                >
                  {tr(
                    'Doctor and psychologist accounts start as pending verification. You can use the calm tools and community straight away, but you will not be shown as verified until the app owner has checked your qualification.',
                    'চিকিৎসক ও মনোবিজ্ঞানীর অ্যাকাউন্ট যাচাই বাকি অবস্থায় শুরু হয়। আপনি সঙ্গে সঙ্গে শান্ত করার টুল ও কমিউনিটি ব্যবহার করতে পারবেন, কিন্তু অ্যাপের মালিক আপনার যোগ্যতা যাচাই না করা পর্যন্ত আপনাকে যাচাইকৃত হিসেবে দেখানো হবে না।',
                  )}
                </p>
              </>
            )}
            {mode !== 'reset' && (
              <Field
                label={t('auth.password')}
                hint={mode === 'signup' ? t('auth.passwordHint') : undefined}
              >
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete={
                      mode === 'signin' ? 'current-password' : 'new-password'
                    }
                    enterKeyHint="done"
                    className="pr-14"
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword
                        ? t('auth.hidePassword')
                        : t('auth.showPassword')
                    }
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-1 min-w-11 rounded-lg px-2.5 text-xs font-medium text-mist-500 hover:text-glow-300"
                  >
                    {showPassword ? t('auth.hide') : t('auth.show')}
                  </button>
                </div>
              </Field>
            )}
            {mode !== 'reset' && (
              <div className="mb-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-mist-300">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-5 w-5 shrink-0"
                  />
                  {tr(
                    'Remember me on this device',
                    'এই ডিভাইসে আমাকে মনে রাখুন',
                  )}
                </label>
                <p className="mt-0.5 text-xs leading-relaxed text-mist-500">
                  {rememberMe
                    ? tr(
                        'You stay signed in on this device. Uncheck this on a shared device.',
                        'আপনি এই ডিভাইসে সাইন ইন থাকবেন। ভাগ করে ব্যবহার করা ডিভাইসে এটি আনচেক করুন।',
                      )
                    : tr(
                        'Shared-device mode: you will be signed out when this tab or browser closes. Panic Mode and helplines always work without signing in.',
                        'ভাগ করা ডিভাইসের মোড: এই ট্যাব বা ব্রাউজার বন্ধ করলেই সাইন আউট হয়ে যাবেন। Panic Mode ও হেল্পলাইন সাইন ইন ছাড়াই সবসময় কাজ করে।',
                      )}
                </p>
              </div>
            )}
            {error && (
              <p className="text-sm text-rosesoft-300 bg-rosesoft-300/10 border border-rosesoft-300/25 rounded-2xl px-3.5 py-2.5 mb-3">
                {error}
              </p>
            )}
            {info && (
              <p className="text-sm text-glow-300 bg-glow-500/10 border border-glow-500/25 rounded-2xl px-3.5 py-2.5 mb-3">
                {info}
              </p>
            )}
            <PrimaryButton type="submit" disabled={busy}>
              {busy
                ? t('auth.pleaseWait')
                : mode === 'signin'
                  ? t('auth.signIn')
                  : mode === 'signup'
                    ? t('auth.createAccount')
                    : t('auth.sendReset')}
            </PrimaryButton>
          </form>
          {mode !== 'reset' && (
            <p className="mt-3 text-xs leading-relaxed text-mist-500">
              {tr(
                'When you sign in, your name, email, sign-in provider and join date are saved to a member directory only the app owner (admin) can see — never moderators, and never your journal, check-ins or other private data. Synced data is protected by Firebase rules and encryption in transit/at rest, but it is not end-to-end encrypted: the project owner with Firebase console access could technically access it, and does not.',
                'সাইন ইন করলে আপনার নাম, ইমেইল, সাইন-ইন প্রোভাইডার ও যোগ দেওয়ার তারিখ একটি মেম্বার ডিরেক্টরিতে সংরক্ষিত হয়, যা শুধু অ্যাপের মালিক (অ্যাডমিন) দেখতে পারেন — মডারেটররা কখনো নয়, আর আপনার জার্নাল, চেক-ইন বা অন্য প্রাইভেট ডেটা কখনোই নয়। সিঙ্ক করা ডেটা Firebase-এর নিয়ম ও যাতায়াত/সংরক্ষণে এনক্রিপশন দিয়ে সুরক্ষিত, কিন্তু এটি এন্ড-টু-এন্ড এনক্রিপ্টেড নয়: Firebase কনসোলে প্রবেশাধিকার থাকা প্রজেক্ট মালিক কারিগরিভাবে এটি দেখতে পারতেন, কিন্তু দেখেন না।',
              )}
            </p>
          )}

          {mode !== 'reset' && (
            <button
              type="button"
              disabled={busy}
              onClick={google}
              className="mt-3 w-full rounded-2xl border border-mist-500/30 bg-mist-500/10 px-4 py-3 text-sm font-medium text-mist-50 transition hover:bg-mist-500/20 disabled:opacity-50"
            >
              {busy ? t('auth.pleaseWait') : t('auth.google')}
            </button>
          )}

          <div className="mt-5 text-center text-sm space-y-2">
            {mode === 'signin' && (
              <>
                <button
                  className="text-glow-300 flex min-h-11 w-full items-center justify-center"
                  onClick={() => changeMode('signup')}
                >
                  {t('auth.newHere')}
                </button>
                <button
                  className="text-mist-500 hover:text-mist-300 flex min-h-11 w-full items-center justify-center"
                  onClick={() => changeMode('reset')}
                >
                  {t('auth.forgot')}
                </button>
              </>
            )}
            {mode !== 'signin' && (
              <button
                className="text-glow-300 flex min-h-11 w-full items-center justify-center"
                onClick={() => changeMode('signin')}
              >
                {t('auth.backToSignIn')}
              </button>
            )}
          </div>
        </Card>

        {onBackToGuest && (
          <button
            type="button"
            onClick={onBackToGuest}
            className="mt-3 min-h-11 w-full rounded-2xl px-4 py-2 text-sm font-medium text-mist-500 transition hover:text-mist-100"
          >
            {tr('Back to guest mode', 'অতিথি মোডে ফিরুন')}
          </button>
        )}

        <AppFooter className="mt-6 !pb-6" />

        <SafetyNote />
      </div>
    </main>
  );
}
