/**
 * Sign-in prompt shown to guests in place of an account-only screen
 * (thought journal, episode tracker). Guests never meet a form whose
 * Save button silently does nothing: the screen says plainly that it
 * needs an account, offers sign-in, and points back to the guest
 * tools that do work without one.
 */
import { useLanguage } from '../i18n/LanguageContext';
import { Card, GhostButton, PageHeader, PrimaryButton, Screen } from './ui';

export default function GuestSignInPrompt({
  title,
  body,
  onSignIn,
  onGuestTools,
}: {
  title: string;
  body: string;
  onSignIn: () => void;
  /** Back to a guest-usable screen (e.g. Practice). */
  onGuestTools?: () => void;
}) {
  const { tr } = useLanguage();
  return (
    <Screen>
      <PageHeader
        kicker={tr('Guest mode', 'অতিথি মোড')}
        title={title}
        sub={body}
      />
      <Card className="mx-auto max-w-xl border-glow-400/25 bg-glow-500/10 text-center lg:max-w-2xl">
        <p className="text-sm leading-relaxed text-mist-100">
          {tr(
            'You are browsing as a guest, so this part needs an account to save anything. Panic Mode, breathing and grounding, calm games, helplines, hospitals, learning, chat, check-ins and your on-device contacts all work without signing in.',
            'আপনি অতিথি হিসেবে দেখছেন, তাই এখানে কিছু সংরক্ষণ করতে অ্যাকাউন্ট লাগবে। Panic Mode, শ্বাস-প্রশ্বাস ও গ্রাউন্ডিং, শান্ত করার খেলা, হেল্পলাইন, হাসপাতাল, শেখা, চ্যাট, চেক-ইন এবং ডিভাইসে রাখা কন্টাক্ট — সবই সাইন ইন ছাড়া কাজ করে।',
          )}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-mist-300">
          {tr(
            'Signing in does not delete what you saved as a guest on this device — it stays here and comes back when you return to guest mode.',
            'সাইন ইন করলে এই ডিভাইসে অতিথি হিসেবে সংরক্ষণ করা কিছু মুছে যাবে না — তা এখানেই থাকবে এবং অতিথি মোডে ফিরলে আবার দেখা যাবে।',
          )}
        </p>
        <div className="mt-5 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <PrimaryButton onClick={onSignIn} className="sm:w-auto">
            {tr('Sign in', 'সাইন ইন করুন')}
          </PrimaryButton>
          {onGuestTools && (
            <GhostButton onClick={onGuestTools} className="sm:w-auto">
              {tr('Use guest tools instead', 'বরং অতিথি টুল ব্যবহার করুন')}
            </GhostButton>
          )}
        </div>
      </Card>
    </Screen>
  );
}
