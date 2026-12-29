/**
 * Consistent footer on every screen: About story, contact links,
 * and maker credit. No email — none is public in the repo.
 */
import { useLanguage } from '../i18n/LanguageContext';

export default function AppFooter({ className = '' }: { className?: string }) {
  const { t, tr } = useLanguage();
  // Inline sr-only hint (#485): AppFooter ships in the entry chunk,
  // so it must not pull the ui module in just for NewTabHint.
  const newTabHint = tr('(opens in a new tab)', '(নতুন ট্যাবে খুলবে)');
  const linkClass =
    'inline-flex min-h-11 items-center px-2 text-mist-500 hover:text-glow-300 text-center text-[13px] font-medium leading-snug underline-offset-4 transition hover:underline sm:text-sm';
  return (
    <footer
      className={`border-night-700/50 mx-auto w-full max-w-7xl border-t px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 text-center lg:pb-10 2xl:max-w-[96rem] ${className}`}
    >
      <nav aria-label={t('footer.navLabel')} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-1 sm:gap-x-5">
        <a href="/about" className={linkClass}>
          {t('about.link')}
        </a>
        <a
          href="https://github.com/hasan2733/panic-support-website"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          GitHub
         <span className="sr-only"> {newTabHint}</span></a>
        <a
          href="https://abidhasan27.me"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          {tr('Portfolio', 'পোর্টফোলিও')}
         <span className="sr-only"> {newTabHint}</span></a>
      </nav>
      <p className="text-mist-500 mt-1 px-1 text-sm leading-relaxed">
        {t('footer.builtWith')}{' '}
        <a
          href="https://abidhasan27.me"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center px-1 text-glow-300 font-medium underline-offset-4 hover:underline"
        >
          Abid Hasan
         <span className="sr-only"> {newTabHint}</span></a>
      </p>
    </footer>
  );
}
