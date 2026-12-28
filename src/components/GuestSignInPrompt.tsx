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
            'What you saved as a guest stays on this device if you sign in. It is not moved into the account you sign in to.',
            'সাইন ইন করলেও অতিথি হিসেবে এই ডিভাইসে সংরক্ষণ করা তথ্য এখানেই থাকবে। যে অ্যাকাউন্টে সাইন ইন করবেন, সেখানে তা চলে যাবে না।',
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
