/**
 * Home view for doctor / psychologist accounts (patient home stays
 * the existing Dashboard). Distinct heading and profile emphasis,
 * verification status shown honestly — pending/rejected accounts are
 * never presented as verified — plus links into community and the
 * calm tools. No diagnosis, dose, or personal-number offering: the
 * community guidance below states that boundary plainly.
 */
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import type { RoleProfile } from '../lib/roleProfile';
import { CrisisPillStrip } from './CrisisPills';
import {
  Card,
  Field,
  PageHeader,
  PrimaryButton,
  Screen,
  SectionTitle,
} from './ui';
import type { MoreView, TabId } from '../types';

export default function RoleHome({
  profile,
  onTab,
  onMore,
  onCommunity,
  onPanic,
}: {
  profile: RoleProfile;
  onTab: (t: TabId) => void;
  onMore?: (v: Exclude<MoreView, null>) => void;
  onCommunity?: () => void;
  onPanic?: () => void;
}) {
  const { user, updateRoleProfile } = useAuth();
  const { tr } = useLanguage();
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [specialty, setSpecialty] = useState(profile.specialty);
  const [qualification, setQualification] = useState(profile.qualification);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const isDoctor = profile.role === 'doctor';
  const roleLabel = isDoctor
    ? tr('Doctor', 'চিকিৎসক')
    : tr('Psychologist', 'মনোবিজ্ঞানী');
  const greetingName =
    profile.displayName.trim() || user?.displayName?.trim() || '';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaved(false);
    if (!displayName.trim() || !specialty.trim() || !qualification.trim()) {
      setError(
        tr(
          'Please keep your name, specialty and qualification filled in — verification is checked against them.',
          'অনুগ্রহ করে আপনার নাম, বিশেষত্ব ও যোগ্যতা পূরণ করে রাখুন — এগুলোর ভিত্তিতেই যাচাই করা হয়।',
        ),
      );
      return;
    }
    setBusy(true);
    try {
      if (!updateRoleProfile) throw new Error('profile update unavailable');
      await updateRoleProfile({
        displayName: displayName.trim(),
        specialty: specialty.trim(),
        qualification: qualification.trim(),
      });
      setSaved(true);
    } catch {
      setError(
        tr(
          'Your profile could not be saved. Check your connection and try again.',
          'আপনার প্রোফাইল সংরক্ষণ করা যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageHeader
        kicker={roleLabel}
        title={
          isDoctor
            ? tr('Doctor home', 'চিকিৎসকের হোম')
            : tr('Psychologist home', 'মনোবিজ্ঞানীর হোম')
        }
        sub={
          greetingName
            ? tr(
                `Welcome, ${greetingName}. Thank you for supporting people here.`,
                `স্বাগতম, ${greetingName}। এখানে মানুষকে সহায়তা করার জন্য ধন্যবাদ।`,
              )
            : tr(
                'Thank you for supporting people here.',
                'এখানে মানুষকে সহায়তা করার জন্য ধন্যবাদ।',
              )
        }
      />

      <CrisisPillStrip className="mb-5" />

      {profile.verificationStatus === 'pending' && (
        <div
          role="status"
          className="mb-5 rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3.5 text-sm leading-relaxed text-mist-100"
        >
          <p className="font-semibold text-mist-50">
            {tr('Verification pending', 'যাচাই বাকি আছে')}
          </p>
          <p className="mt-1">
            {tr(
              'Your account is not verified yet. The app owner checks your specialty and qualification first; until then you can use the calm tools and community as a member, and you will not be shown as a verified professional.',
              'আপনার অ্যাকাউন্ট এখনো যাচাই করা হয়নি। অ্যাপের মালিক প্রথমে আপনার বিশেষত্ব ও যোগ্যতা যাচাই করবেন; ততদিন আপনি সদস্য হিসেবে শান্ত করার টুল ও কমিউনিটি ব্যবহার করতে পারবেন, এবং আপনাকে যাচাইকৃত পেশাজীবী হিসেবে দেখানো হবে না।',
            )}
          </p>
        </div>
      )}
      {profile.verificationStatus === 'rejected' && (
        <div
          role="status"
          className="mb-5 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-4 py-3.5 text-sm leading-relaxed text-mist-100"
        >
          <p className="font-semibold text-mist-50">
            {tr('Verification not approved', 'যাচাই অনুমোদিত হয়নি')}
          </p>
          <p className="mt-1">
            {tr(
              'Your professional account was not verified, so you are not shown as a verified professional. Please check that your specialty and qualification below are complete and correct.',
              'আপনার পেশাগত অ্যাকাউন্ট যাচাই করা হয়নি, তাই আপনাকে যাচাইকৃত পেশাজীবী হিসেবে দেখানো হয় না। অনুগ্রহ করে নিচে আপনার বিশেষত্ব ও যোগ্যতা সম্পূর্ণ ও সঠিক আছে কিনা যাচাই করুন।',
            )}
          </p>
          {profile.rejectionNote && (
            <p className="mt-2 text-mist-300">{profile.rejectionNote}</p>
          )}
        </div>
      )}
      {profile.verificationStatus === 'verified' && (
        <div
          role="status"
          className="mb-5 rounded-2xl border border-glow-400/40 bg-glow-500/10 px-4 py-3.5 text-sm leading-relaxed text-mist-100"
        >
          <p className="font-semibold text-glow-300">
            {isDoctor
              ? tr('Verified doctor', 'যাচাইকৃত চিকিৎসক')
              : tr('Verified psychologist', 'যাচাইকৃত মনোবিজ্ঞানী')}
          </p>
          <p className="mt-1">
            {tr(
              'Your qualification has been checked by the app owner. Thank you for being here for people in distress.',
              'অ্যাপের মালিক আপনার যোগ্যতা যাচাই করেছেন। বিপদে থাকা মানুষের পাশে থাকার জন্য ধন্যবাদ।',
            )}
          </p>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle
            sub={tr(
              'Support people in the community and keep your own calm tools close. In the community, please do not diagnose anyone, suggest medicine doses, or share personal phone numbers — encourage urgent cases to call 999.',
              'কমিউনিটিতে মানুষকে সহায়তা করুন এবং নিজের শান্ত করার টুলগুলো কাছে রাখুন। কমিউনিটিতে অনুগ্রহ করে কারো রোগ নির্ণয় করবেন না, ওষুধের মাত্রা সাজেস্ট করবেন না, বা ব্যক্তিগত ফোন নম্বর শেয়ার করবেন না — জরুরি ক্ষেত্রে 999 নম্বরে কল করতে উৎসাহ দিন।',
            )}
          >
            {tr('Where you can help', 'যেখানে আপনি সহায়তা করতে পারেন')}
          </SectionTitle>
          <div className="grid gap-2">
            {onCommunity && (
              <button
                type="button"
                onClick={onCommunity}
                className="min-h-11 rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3 text-left text-sm font-medium text-glow-300 transition hover:bg-glow-400/20"
              >
                {tr('Open community', 'কমিউনিটি খুলুন')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onTab('practice')}
              className="min-h-11 rounded-2xl border border-night-700/70 bg-night-900/60 px-4 py-3 text-left text-sm font-medium text-mist-100 transition hover:bg-night-850"
            >
              {tr(
                'Calm tools — breathing and grounding',
                'শান্ত করার টুল — শ্বাস-প্রশ্বাস ও গ্রাউন্ডিং',
              )}
            </button>
            <button
              type="button"
              onClick={() => onTab('learn')}
              className="min-h-11 rounded-2xl border border-night-700/70 bg-night-900/60 px-4 py-3 text-left text-sm font-medium text-mist-100 transition hover:bg-night-850"
            >
              {tr('Learning library', 'শেখার লাইব্রেরি')}
            </button>
            {onMore && (
              <button
                type="button"
                onClick={() => onMore('checkin')}
                className="min-h-11 rounded-2xl border border-night-700/70 bg-night-900/60 px-4 py-3 text-left text-sm font-medium text-mist-100 transition hover:bg-night-850"
              >
                {tr('Your own daily check-in', 'আপনার নিজের দৈনিক চেক-ইন')}
              </button>
            )}
            {onPanic && (
              <button
                type="button"
                onClick={onPanic}
                className="min-h-11 rounded-2xl border border-night-700/70 bg-night-900/60 px-4 py-3 text-left text-sm font-medium text-mist-100 transition hover:bg-night-850"
              >
                {tr(
                  'Panic Mode — calm space now',
                  'প্যানিক মোড — এখনই শান্ত জায়গা',
                )}
              </button>
            )}
          </div>
        </Card>

        <Card>
          <SectionTitle
            sub={tr(
              'These details are what verification is checked against. Your role and verification status cannot be changed here.',
              'এই তথ্যগুলোর ভিত্তিতেই যাচাই করা হয়। আপনার ভূমিকা ও যাচাইয়ের অবস্থা এখান থেকে বদলানো যায় না।',
            )}
          >
            {tr('Your professional profile', 'আপনার পেশাগত প্রোফাইল')}
          </SectionTitle>
          <form onSubmit={save}>
            <Field label={tr('Your name', 'আপনার নাম')}>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
              />
            </Field>
            <Field label={tr('Specialty', 'বিশেষত্ব')}>
              <input
                type="text"
                required
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                autoComplete="organization-title"
              />
            </Field>
            <Field label={tr('Qualification', 'যোগ্যতা')}>
              <input
                type="text"
                required
                value={qualification}
                onChange={(e) => setQualification(e.target.value)}
              />
            </Field>
            {error && (
              <p
                role="alert"
                className="mb-3 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2.5 text-sm text-rosesoft-300"
              >
                {error}
              </p>
            )}
            {saved && (
              <p
                role="status"
                className="mb-3 rounded-2xl border border-glow-500/25 bg-glow-500/10 px-3.5 py-2.5 text-sm text-glow-300"
              >
                {tr('Profile saved.', 'প্রোফাইল সংরক্ষিত হয়েছে।')}
              </p>
            )}
            <PrimaryButton type="submit" disabled={busy}>
              {busy
                ? tr('Please wait…', 'অনুগ্রহ করে অপেক্ষা করুন…')
                : tr('Save profile', 'প্রোফাইল সংরক্ষণ করুন')}
            </PrimaryButton>
          </form>
        </Card>
      </div>
    </Screen>
  );
}
