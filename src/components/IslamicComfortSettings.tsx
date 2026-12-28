/**
 * Settings control for the neutral faith / reflection chooser
 * (issue #350, replacing the Islam-only toggle from #125).
 * The choice stays on this device only — it is not synced or shared,
 * and it can be changed or cleared here at any time.
 */
import { useLanguage } from '../i18n/LanguageContext';
import FaithChooser from './FaithChooser';
import { Card } from './ui';

export default function IslamicComfortSettings() {
  const { tr } = useLanguage();
  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('Faith & reflection choice', 'ধর্ম ও ভাবনার পছন্দ')}
      </h3>
      <p className="mb-3 text-sm leading-relaxed text-mist-400">
        {tr(
          'Optional faith or secular reflection content in the Faith corner, hidden unless you choose a path. A faith or reflection practice — not medical treatment. Kept only on this device.',
          'বিশ্বাস ও উক্তি অংশে ঐচ্ছিক ধর্মীয় বা ধর্মনিরপেক্ষ ভাবনার বিষয়বস্তু — পথ না বাছলে লুকানো থাকে। এটি ধর্মীয় বা ভাবনার অনুশীলন, চিকিৎসা নয়। শুধু এই ডিভাইসেই রাখা হয়।',
        )}
      </p>
      <FaithChooser />
    </Card>
  );
}
