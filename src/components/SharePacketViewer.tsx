/**
 * Read-only, print-friendly viewer for expiring clinician share packets (#387).
 *
 * Decrypts client-side from the URL `#share=...&k=...` fragment OR from an
 * uploaded encrypted `.psw-share.json` file + pasted key. Shows a calm
 * unavailable view when expired, revoked, or tampered.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  decryptSharePacket,
  parseShareFragment,
  type DecryptPacketResult,
  type EncryptedShareEnvelope,
} from '../lib/sharePacket';
import { Card, Field, GhostButton, PrimaryButton, fmtDateTime } from './ui';

export default function SharePacketViewer({ onExit }: { onExit: () => void }) {
  const { tr } = useLanguage();
  const [result, setResult] = useState<DecryptPacketResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [manualFile, setManualFile] = useState<EncryptedShareEnvelope | null>(
    null,
  );
  const [manualKey, setManualKey] = useState('');

  useEffect(() => {
    let active = true;
    const parsed = parseShareFragment(window.location.hash);
    if (!parsed) {
      setResult(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void decryptSharePacket(parsed.envelope, parsed.keyBase64Url).then((res) => {
      if (active) {
        setResult(res);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const unlockManualFile = async () => {
    if (!manualFile || !manualKey.trim()) return;
    setLoading(true);
    const res = await decryptSharePacket(manualFile, manualKey.trim());
    setResult(res);
    setLoading(false);
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 text-mist-100">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <GhostButton onClick={onExit}>
          {tr('← Back to app', '← অ্যাপে ফিরুন')}
        </GhostButton>
        {result?.status === 'ok' && (
          <PrimaryButton onClick={() => window.print()}>
            {tr('Print summary', 'সংক্ষেপ প্রিন্ট করুন')}
          </PrimaryButton>
        )}
      </div>

      {loading && (
        <Card>
          <p role="status" className="text-sm text-mist-400">
            {tr('Decrypting packet locally…', 'এই ডিভাইসে প্যাকেট খোলা হচ্ছে…')}
          </p>
        </Card>
      )}

      {!loading && result && result.status !== 'ok' && (
        <Card>
          <h1 className="font-display text-xl font-semibold text-mist-100">
            {result.status === 'expired'
              ? tr('This share packet has expired', 'এই শেয়ার প্যাকেটের মেয়াদ শেষ হয়েছে')
              : result.status === 'revoked'
                ? tr('This share packet was revoked', 'এই শেয়ার প্যাকেট বাতিল করা হয়েছে')
                : tr('This share packet cannot be opened', 'এই শেয়ার প্যাকেট খোলা যায়নি')}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-mist-400">
            {tr(
              'No personal records are displayed. Ask the person who shared this summary to generate a new packet if needed.',
              'কোনো ব্যক্তিগত তথ্য দেখানো হয়নি। প্রয়োজন হলে যিনি শেয়ার করেছেন তাঁকে নতুন প্যাকেট তৈরি করতে বলুন।',
            )}
          </p>
        </Card>
      )}

      {!loading && !result && (
        <Card>
          <h1 className="font-display text-xl font-semibold text-mist-100">
            {tr('Open encrypted share packet', 'এনক্রিপ্টেড শেয়ার প্যাকেট খুলুন')}
          </h1>
          <p className="mt-1 text-sm text-mist-400">
            {tr(
              'Upload a `.psw-share.json` file and enter the key shared with you.',
              'একটি `.psw-share.json` ফাইল আপলোড করুন এবং শেয়ার করা কী লিখুন।',
            )}
          </p>
          <div className="mt-4 space-y-3">
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => {
                  try {
                    setManualFile(JSON.parse(txt) as EncryptedShareEnvelope);
                  } catch {
                    setManualFile(null);
                  }
                });
              }}
            />
            <Field label={tr('Decryption key', 'ডিক্রিপশন কী')}>
              <input
                type="password"
                value={manualKey}
                onChange={(e) => setManualKey(e.target.value)}
                placeholder={tr('Paste packet key…', 'প্যাকেট কী পেস্ট করুন…')}
              />
            </Field>
            <PrimaryButton
              onClick={() => void unlockManualFile()}
              disabled={!manualFile || !manualKey.trim()}
            >
              {tr('Open packet', 'প্যাকেট খুলুন')}
            </PrimaryButton>
          </div>
        </Card>
      )}

      {!loading && result?.status === 'ok' && (
        <article className="space-y-4">
          <Card>
            <h1 className="font-display text-2xl font-semibold text-mist-100">
              {tr('Shared Self-Reflection Summary', 'শেয়ার করা আত্ম-পর্যবেক্ষণ সংক্ষেপ')}
            </h1>
            <p className="mt-1 text-sm text-mist-400">
              {result.payload.rangeStart} → {result.payload.rangeEnd} ·{' '}
              {tr(
                `Expires ${fmtDateTime(result.payload.expiresAt)}`,
                `মেয়াদ শেষ ${fmtDateTime(result.payload.expiresAt)}`,
              )}
            </p>
            <p className="mt-2 text-xs text-mist-500">
              {tr(
                'Read-only snapshot selected by the user. Personal self-tracking only — not a medical diagnosis or treatment plan.',
                'ব্যবহারকারীর নির্বাচিত শুধু-পড়ার সংক্ষেপ। এটি ব্যক্তিগত আত্ম-পর্যবেক্ষণ — কোনো রোগ নির্ণয় বা চিকিৎসা পরিকল্পনা নয়।',
              )}
            </p>
          </Card>

          {result.payload.data.checkIns && (
            <Card>
              <h2 className="font-display text-lg font-semibold text-mist-100">
                {tr('Daily check-ins', 'দৈনিক চেক-ইন')}
              </h2>
              {result.payload.data.checkIns.length === 0 ? (
                <p className="mt-1 text-sm text-mist-500">
                  {tr('None recorded in this range.', 'এই সময়ে কিছু লগ নেই।')}
                </p>
              ) : (
                <ul className="mt-2 space-y-2 text-sm text-mist-200">
                  {result.payload.data.checkIns.map((c) => (
                    <li
                      key={c.date}
                      className="rounded-xl border border-night-700/70 p-2.5"
                    >
                      <strong>{c.date}</strong> ·{' '}
                      {tr('Mood', 'মেজাজ')}: {c.mood ?? '–'}/10 ·{' '}
                      {tr('Anxiety', 'উদ্বেগ')}: {c.anxietyAvg ?? '–'}/10 ·{' '}
                      {tr('Sleep', 'ঘুম')}: {c.sleepHours ?? '–'}h
                      {c.note && <p className="mt-1 text-mist-300">{c.note}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {result.payload.data.episodes && (
            <Card>
              <h2 className="font-display text-lg font-semibold text-mist-100">
                {tr('Episodes', 'এপিসোড')}
              </h2>
              {result.payload.data.episodes.length === 0 ? (
                <p className="mt-1 text-sm text-mist-500">
                  {tr('None recorded in this range.', 'এই সময়ে কিছু লগ নেই।')}
                </p>
              ) : (
                <ul className="mt-2 space-y-2 text-sm text-mist-200">
                  {result.payload.data.episodes.map((ep, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border border-night-700/70 p-2.5"
                    >
                      <strong>{ep.date}</strong> · {ep.classification} ·{' '}
                      {ep.intensity}/10
                      {ep.symptoms.length > 0 && (
                        <span> · {ep.symptoms.join(', ')}</span>
                      )}
                      {ep.context && <p className="mt-1 text-mist-300">{ep.context}</p>}
                      {ep.afterwards && (
                        <p className="text-xs text-mist-400">{ep.afterwards}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {result.payload.data.routine && (
            <Card>
              <h2 className="font-display text-lg font-semibold text-mist-100">
                {tr('Medicine & routine reminders', 'ওষুধ ও রুটিন রিমাইন্ডার')}
              </h2>
              {result.payload.data.routine.length === 0 ? (
                <p className="mt-1 text-sm text-mist-500">
                  {tr('None saved.', 'কিছু সংরক্ষিত নেই।')}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-sm text-mist-200">
                  {result.payload.data.routine.map((r, idx) => (
                    <li key={idx}>
                      <strong>{r.name}</strong> ({r.type}) — {r.times.join(', ')}
                      {r.food ? ` · ${r.food}` : ''}
                      {!r.enabled ? tr(' (paused)', ' (বিরতি)') : ''}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </article>
      )}

      {/* 999-first crisis footer */}
      <footer className="mt-8 border-t border-night-700/70 pt-4 text-xs leading-relaxed text-mist-500">
        {tr(
          'This summary is not a diagnosis, treatment plan, or medical advice. For emergencies or severe symptoms, call 999 first (free, 24/7). To talk to someone: Kaan Pete Roi 09612-119911, daily 3pm–3am (not 24/7; normal call charges may apply).',
          'এই সংক্ষেপ কোনো রোগ নির্ণয়, চিকিৎসা পরিকল্পনা বা চিকিৎসা পরামর্শ নয়। জরুরি বা গুরুতর লক্ষণে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কথা বলার জন্য: কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।',
        )}
      </footer>
    </main>
  );
}
