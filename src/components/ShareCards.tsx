/**
 * F31/F39 free alternatives: a user-controlled summary card and a
 * care-partner "how to help me" one-pager. Both are built and
 * exported entirely on this device (print / copy / download) — no
 * share-link backend, no account grant, nothing uploaded. The user
 * previews exactly what is included before exporting, sensitive
 * sections start off, and the copy says a sent card cannot be
 * taken back.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { SafetyPlanFields } from '../lib/safetyPlan';
import { copyTextToClipboard } from '../lib/safetyPlan';
import {
  DEFAULT_SUMMARY_SECTIONS,
  SHARE_HONESTY,
  buildCarePartnerPrintHtml,
  buildCarePartnerText,
  buildSummaryCardPrintHtml,
  buildSummaryCardText,
  downloadCardText,
  isCarePartnerEmpty,
  isSummaryCardEmpty,
  loadCarePartner,
  saveCarePartner,
  type CarePartnerFields,
  type SummaryCardInput,
  type SummaryCardSections,
} from '../lib/shareCard';
import { readToolbox, subscribeToolbox, type ToolId } from '../lib/toolbox';
import type { TrustedContact } from '../types';
import { Card, GhostButton } from './ui';

const TOOL_NAMES: Record<ToolId, { en: string; bn: string }> = {
  notes: { en: 'Calm notes', bn: 'শান্ত নোট' },
  practice: { en: 'Practice studio', bn: 'অনুশীলন' },
  chat: { en: 'Reflection chat', bn: 'প্রতিফলন চ্যাট' },
  checkin: { en: 'Daily check-in', bn: 'দৈনিক চেক-ইন' },
  faith: { en: 'Faith corner', bn: 'বিশ্বাসের কোণ' },
  episodes: { en: 'Episode tracker', bn: 'এপিসোড ট্র্যাকার' },
  hospitals: { en: 'Nearby hospitals', bn: 'কাছের হাসপাতাল' },
  learn: { en: 'Learning library', bn: 'শেখার লাইব্রেরি' },
  settings: { en: 'Settings', bn: 'সেটিংস' },
};

function printHtml(html: string): boolean {
  const win = window.open('', '_blank', 'width=860,height=900');
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  win.opener = null;
  win.focus();
  win.onafterprint = () => {
    try {
      win.close();
    } catch {
      /* already closed */
    }
  };
  win.print();
  return true;
}

export default function ShareCards({
  uid,
  plan,
  trustedList,
}: {
  uid: string | null;
  plan: SafetyPlanFields;
  trustedList: TrustedContact[];
}) {
  const { language, tr } = useLanguage();
  const [sections, setSections] = useState<SummaryCardSections>(
    DEFAULT_SUMMARY_SECTIONS,
  );
  const [contactId, setContactId] = useState('');
  const [care, setCare] = useState<CarePartnerFields>(() => loadCarePartner(uid));
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Toolbox pins are encrypted at rest (#512) and may decrypt after
  // first render; recompute the summary when they land.
  const [toolboxTick, setToolboxTick] = useState(0);
  useEffect(() => subscribeToolbox(() => setToolboxTick((n) => n + 1)), []);
  const chosenContact =
    trustedList.find((c) => c.id === contactId) ?? null;
  const summaryInput: SummaryCardInput = useMemo(
    () => ({
      plan,
      copingToolNames: readToolbox(uid).map((id) =>
        language === 'bn' ? TOOL_NAMES[id].bn : TOOL_NAMES[id].en,
      ),
      trustedContact: chosenContact
        ? { name: chosenContact.name, phone: chosenContact.phone }
        : null,
      sections,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, uid, language, chosenContact, sections, toolboxTick],
  );
  const summaryPreview = buildSummaryCardText(summaryInput, language);
  const carePreview = buildCarePartnerText(care, language);
  const dateStr = new Date().toLocaleDateString(
    language === 'bn' ? 'bn-BD' : undefined,
    { year: 'numeric', month: 'long', day: 'numeric' },
  );

  const flash = (text: string) => {
    setError('');
    setMsg(text);
    window.setTimeout(() => setMsg(''), 3000);
  };
  const fail = (text: string) => {
    setMsg('');
    setError(text);
  };
  const copy = async (text: string) => {
    if (await copyTextToClipboard(text)) {
      flash(tr('Copied as text.', 'টেক্সট হিসেবে কপি হয়েছে।'));
    } else {
      fail(
        tr(
          'Could not copy automatically. Select the preview text and copy it manually.',
          'নিজে থেকে কপি করা যায়নি। প্রিভিউয়ের টেক্সট বেছে নিয়ে নিজে কপি করুন।',
        ),
      );
    }
  };
  const print = (html: string) => {
    if (!printHtml(html)) {
      fail(
        tr(
          'Your browser blocked the print window. Allow pop-ups for this site and try again.',
          'আপনার ব্রাউজার ছাপার উইন্ডো আটকে দিয়েছে। এই সাইটের জন্য পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const toggle = (key: keyof SummaryCardSections) =>
    setSections((s) => ({ ...s, [key]: !s[key] }));

  const sectionToggle = (
    key: keyof SummaryCardSections,
    label: string,
    hint?: string,
  ) => (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-night-700/70 p-3">
      <input
        type="checkbox"
        checked={sections[key]}
        onChange={() => toggle(key)}
        className="mt-1 h-5 w-5 shrink-0"
      />
      <span>
        <span className="block text-sm font-medium text-mist-100">{label}</span>
        {hint && (
          <span className="block text-xs leading-relaxed text-mist-400">{hint}</span>
        )}
      </span>
    </label>
  );

  const careField = (
    key: keyof CarePartnerFields,
    label: string,
    placeholder: string,
  ) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-mist-100">{label}</span>
      <textarea
        value={care[key]}
        rows={3}
        placeholder={placeholder}
        onChange={(e) => {
          const next = { ...care, [key]: e.target.value };
          setCare(next);
          saveCarePartner(uid, next);
        }}
        className="w-full rounded-2xl border border-night-700/70 bg-transparent p-3 text-sm leading-relaxed"
      />
    </label>
  );

  const exportRow = (
    disabled: boolean,
    onPrint: () => void,
    onCopy: () => void,
    onDownload: () => void,
  ) => (
    <div className="grid grid-cols-3 gap-2">
      <GhostButton disabled={disabled} onClick={onPrint}>
        {tr('Print', 'ছাপুন')}
      </GhostButton>
      <GhostButton disabled={disabled} onClick={onCopy}>
        {tr('Copy', 'কপি করুন')}
      </GhostButton>
      <GhostButton disabled={disabled} onClick={onDownload}>
        {tr('Download', 'ডাউনলোড')}
      </GhostButton>
    </div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <h3 className="mb-1 font-display text-lg text-mist-50">
          {tr('Share a summary card', 'সারসংক্ষেপ কার্ড শেয়ার করুন')}
        </h3>
        <p className="mb-3 text-xs leading-relaxed text-mist-400">
          {tr(
            'Choose what goes on the card, check the preview, then print, copy or download it here. Nothing is uploaded and nobody gets access to your account.',
            'কার্ডে কী থাকবে বেছে নিন, প্রিভিউ দেখুন, তারপর এখান থেকেই ছাপুন, কপি বা ডাউনলোড করুন। কিছুই আপলোড হয় না, কেউ আপনার অ্যাকাউন্টের অনুমতি পায় না।',
          )}
        </p>
        <div className="space-y-2">
          {sectionToggle(
            'helplines',
            tr('Emergency numbers (999, Kaan Pete Roi)', 'জরুরি নম্বর (999, কান পেতে রই)'),
          )}
          {sectionToggle(
            'safetyPlan',
            tr('My safety plan', 'আমার নিরাপত্তা পরিকল্পনা'),
            tr('Coping steps and emergency notes from above.', 'উপরের সামলানোর ধাপ ও জরুরি নোট।'),
          )}
          {sectionToggle(
            'copingTools',
            tr('Tools that help me', 'যে টুলগুলো আমাকে সাহায্য করে'),
            tr('Names of your pinned toolbox tools only.', 'শুধু আপনার পিন করা টুলের নাম।'),
          )}
          {sectionToggle(
            'trustedContact',
            tr('One trusted contact', 'একজন বিশ্বস্ত যোগাযোগ'),
            tr('Name and phone of the person you pick below.', 'নিচে বেছে নেওয়া ব্যক্তির নাম ও নম্বর।'),
          )}
        </div>
        {sections.trustedContact && (
          <label className="mt-3 block">
            <span className="mb-1 block text-sm font-medium text-mist-100">
              {tr('Trusted contact to include', 'যে যোগাযোগটি থাকবে')}
            </span>
            <select
              value={contactId}
              onChange={(e) => setContactId(e.target.value)}
              className="min-h-11 w-full rounded-2xl border border-night-700/70 bg-transparent p-3 text-sm"
            >
              <option value="">
                {tr('Choose a contact…', 'যোগাযোগ বেছে নিন…')}
              </option>
              {trustedList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.phone ? ` — ${c.phone}` : ''}
                </option>
              ))}
            </select>
            {trustedList.length === 0 && (
              <span className="mt-1 block text-xs text-mist-400">
                {tr(
                  'No trusted contacts saved yet — add one above first.',
                  'এখনো কোনো বিশ্বস্ত যোগাযোগ সংরক্ষিত নেই — আগে উপরে একজন যোগ করুন।',
                )}
              </span>
            )}
          </label>
        )}
        <p className="mb-1 mt-4 text-sm font-medium text-mist-100">
          {tr('Preview — exactly what will be shared', 'প্রিভিউ — ঠিক যা শেয়ার হবে')}
        </p>
        <pre
          role="region"
          aria-label={tr(
            'Preview — exactly what will be shared',
            'প্রিভিউ — ঠিক যা শেয়ার হবে',
          )}
          tabIndex={0}
          className="max-h-72 overflow-auto whitespace-pre-wrap rounded-2xl border border-night-700/70 p-3 text-sm leading-relaxed text-mist-100 focus-visible:outline-2 focus-visible:outline-glow-400"
        >
          {summaryPreview}
        </pre>
        <div className="mt-3">
          {exportRow(
            isSummaryCardEmpty(summaryInput, language),
            () => print(buildSummaryCardPrintHtml(summaryInput, dateStr, language)),
            () => void copy(summaryPreview),
            () => downloadCardText('summary-card.txt', summaryPreview),
          )}
        </div>
      </Card>

      <Card>
        <h3 className="mb-1 font-display text-lg text-mist-50">
          {tr('“How to help me” card', '“আমাকে যেভাবে সাহায্য করবেন” কার্ড')}
        </h3>
        <p className="mb-3 text-xs leading-relaxed text-mist-400">
          {tr(
            'A one-page card for a family member or friend. Fill it in, then print, copy or download it and hand it over yourself — they never get access to your account or your data.',
            'পরিবারের কেউ বা বন্ধুর জন্য এক পাতার কার্ড। পূরণ করে ছাপুন, কপি বা ডাউনলোড করে নিজে হাতে দিন — তারা কখনো আপনার অ্যাকাউন্ট বা ডেটার অনুমতি পাবে না।',
          )}
        </p>
        <div className="space-y-3">
          {careField(
            'helps',
            tr('What helps me', 'যা আমাকে সাহায্য করে'),
            tr(
              'e.g. Sit near me, speak slowly, remind me it will pass.',
              'যেমন: কাছে বসুন, ধীরে কথা বলুন, মনে করিয়ে দিন এটা কেটে যাবে।',
            ),
          )}
          {careField(
            'doesntHelp',
            tr('What does not help', 'যা সাহায্য করে না'),
            tr(
              'e.g. Please don’t crowd me or tell me to just relax.',
              'যেমন: ভিড় করবেন না, “শান্ত হোন” বলবেন না।',
            ),
          )}
          {careField(
            'whoToCall',
            tr('Who to call', 'কাকে কল করবেন'),
            tr('Name and number of someone you trust.', 'বিশ্বস্ত কারো নাম ও নম্বর।'),
          )}
        </div>
        <p className="mb-1 mt-4 text-sm font-medium text-mist-100">
          {tr('Preview — exactly what will be shared', 'প্রিভিউ — ঠিক যা শেয়ার হবে')}
        </p>
        <pre
          role="region"
          aria-label={tr(
            'Preview — exactly what will be shared',
            'প্রিভিউ — ঠিক যা শেয়ার হবে',
          )}
          tabIndex={0}
          className="max-h-72 overflow-auto whitespace-pre-wrap rounded-2xl border border-night-700/70 p-3 text-sm leading-relaxed text-mist-100 focus-visible:outline-2 focus-visible:outline-glow-400"
        >
          {carePreview}
        </pre>
        <div className="mt-3">
          {exportRow(
            isCarePartnerEmpty(care),
            () => print(buildCarePartnerPrintHtml(care, dateStr, language)),
            () => void copy(carePreview),
            () => downloadCardText('how-to-help-me.txt', carePreview),
          )}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-mist-400">
          {SHARE_HONESTY[language]}
        </p>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-rosesoft-300">
          {error}
        </p>
      )}
      {msg && (
        <p role="status" className="text-sm text-glow-300">
          {msg}
        </p>
      )}
    </div>
  );
}
