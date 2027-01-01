import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import {
  DEFAULT_COMPANION_PREFS,
  writeCompanionPrefs,
} from './companionChoice';
import { HELP_FAQ, HELP_SECTIONS } from './helpContent';

vi.mock('../../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ user: null, loading: false }),
}));
vi.mock('../../components/Dashboard', () => ({ default: () => null }));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

// Keep the public fragments independent of the IDs used to render them.
const sections = [
  ['what_it_is', 'What Joya and Joy can do', 'জয়া আর জয় কী করতে পারে'],
  ['what_it_is_not', 'What they cannot do', 'তারা যা করতে পারে না'],
  ['crisis', 'If you need urgent help', 'জরুরি সাহায্য দরকার হলে'],
  ['privacy', 'Your privacy', 'আপনার গোপনীয়তা'],
  ['microphone', 'Microphone and voice input', 'মাইক্রোফোন আর ভয়েস ইনপুট'],
  ['voices', 'About the voices', 'কণ্ঠ সম্পর্কে'],
  ['guest', 'Using the companion as a guest', 'গেস্ট হিসেবে সঙ্গী ব্যবহার'],
  ['language', 'Language', 'ভাষা'],
  [
    'controls',
    'Calm-motion and low-data controls',
    'শান্ত-গতি আর কম-ডেটা নিয়ন্ত্রণ',
  ],
] as const;

describe.each(['en', 'bn'] as const)('companion help (%s)', (lang) => {
  const local = <T,>(en: T, bn: T) => (lang === 'en' ? en : bn);

  async function fromSettings(choice: 'none' | 'joya') {
    localStorage.setItem('psw_guest_mode', '1');
    localStorage.setItem('psw_language', lang);
    writeCompanionPrefs({
      ...DEFAULT_COMPANION_PREFS,
      lowData: true,
      muted: true,
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<App />);
    fireEvent.click(
      screen.getByRole('button', { name: local('Settings', 'সেটিংস') }),
    );
    const meet = await screen.findByRole(
      'button',
      { name: local('Meet Joya and Joy', 'জয়া ও জয়ের সঙ্গে পরিচিত হোন') },
      { timeout: 5000 },
    );
    if (choice === 'joya') {
      fireEvent.click(
        screen.getByRole('button', { name: local('Joya', 'জয়া') }),
      );
    }
    fireEvent.click(meet);
    return screen.findByRole(
      'dialog',
      { name: local('AI companion', 'এআই সঙ্গী') },
      { timeout: 5000 },
    );
  }

  async function checkHelp(dialog: HTMLElement) {
    const companion = within(dialog);
    const toggle = companion.getByRole('button', {
      name: local('About & help', 'সম্পর্কে ও সাহায্য'),
      expanded: false,
    });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Help content is lazy-loaded into its own chunk (bundle budget),
    // so wait for the region instead of assuming a synchronous render.
    const help = within(
      await companion.findByRole(
        'region',
        { name: local('About Joya and Joy', 'জয়া ও জয় সম্পর্কে') },
        { timeout: 5000 },
      ),
    );

    function expand(label: string) {
      const summary = help.getByText(label, { selector: 'summary' });
      expect(summary).toBeVisible();
      const details = summary.closest('details')!;
      fireEvent.click(summary);
      expect(details).toHaveAttribute('open');
      return details;
    }

    for (const [id, en, bn] of sections) {
      const details = expand(local(en, bn));
      expect(details.id).toBe(`companion-help-${id}`);
      expect(document.querySelectorAll(`#${details.id}`)).toHaveLength(1);
      const section = HELP_SECTIONS.find((s) => s.id === id)!;
      for (const paragraph of section.body[lang]) {
        expect(within(details).getByText(paragraph)).toBeVisible();
      }
    }

    // FAQs have summaries rather than fragment IDs. Each question must
    // reveal its own answer in the active language.
    expect(
      help.getByRole('heading', {
        name: local('Common questions', 'সাধারণ প্রশ্ন'),
      }),
    ).toBeVisible();
    for (const { q, a } of HELP_FAQ) {
      const details = expand(q[lang]);
      expect(within(details).getByText(a[lang])).toBeVisible();
    }
    for (const question of [
      local(/my voice if I use the microphone/, /মাইক্রোফোন ব্যবহার করলে/),
      local(/my conversation saved/, /আমার কথোপকথন কি সংরক্ষিত/),
      local(/I feel unsafe right now/, /এই মুহূর্তে আমার নিরাপদ লাগছে না/),
    ]) {
      expect(help.getByText(question, { selector: 'summary' })).toBeVisible();
    }

    const urgent = companion.getByRole('region', {
      name: local('Urgent help', 'জরুরি সাহায্য'),
    });
    const [call, support] = within(urgent).getAllByRole('link');
    expect(dialog.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    expect(call).toBeVisible();
    expect(call).toHaveAttribute('href', 'tel:999');
    expect(call).toHaveTextContent(local('Call 999', '৯৯৯-এ কল করুন'));
    expect(call).toHaveAccessibleName(
      local(/Call 999 now.*free, 24 hours/, /এখনই ৯৯৯-এ কল করুন.*ফ্রি, ২৪ ঘণ্টা/),
    );
    expect(support).toBeVisible();
    expect(support).toHaveAttribute('href', 'tel:+8809612119911');
    expect(support).toHaveTextContent(local('Kaan Pete Roi', 'কান পেতে রই'));
    expect(support).toHaveAccessibleName(
      local(
        /Kaan Pete Roi 09612-119911.*daily from 3pm to 3am/,
        /কান পেতে রই 09612-119911.*প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা/,
      ),
    );
    return call;
  }

  // Full-App render + lazy help chunk: slow under full-suite load.
  it('reaches chooser help from Settings without a choice', async () => {
    const dialog = await fromSettings('none');
    expect(
      within(dialog).getByRole('radiogroup', {
        name: local('Choose your companion', 'আপনার সঙ্গী বেছে নিন'),
      }),
    ).toBeVisible();
    await checkHelp(dialog);
  }, 20000);

  it('reaches panel help and the emergency link from Settings', async () => {
    const dialog = await fromSettings('joya');
    const panel = within(dialog);
    const skip = panel.getByRole('link', {
      name: local('Skip to emergency help', 'জরুরি সাহায্যে যান'),
    });
    expect(skip).toHaveAttribute('href', '#companion-call-999');
    fireEvent.click(
      panel.getByRole('button', {
        name: local(/About this companion/, /এই সঙ্গী সম্পর্কে/),
      }),
    );
    expect(
      panel.getByText(
        local(/Both voices are computer-generated/, /দুটি কণ্ঠই কম্পিউটারে তৈরি/),
      ),
    ).toBeVisible();
    fireEvent.click(
      panel.getByRole('button', {
        name: local('Close controls', 'নিয়ন্ত্রণ বন্ধ করুন'),
      }),
    );
    fireEvent.click(
      panel.getByRole('button', {
        name: local('More controls', 'আরও নিয়ন্ত্রণ'),
        expanded: false,
      }),
    );
    const call = await checkHelp(dialog);
    const targets = document.querySelectorAll(skip.getAttribute('href')!);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toBe(call);
  }, 20000);
});
