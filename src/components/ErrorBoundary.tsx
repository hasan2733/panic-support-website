/**
 * Top-level error boundary: a render crash in any screen shows a calm
 * recovery message instead of a blank page. It sits outside the
 * language provider (main.tsx), so it reads the stored language choice
 * directly and renders in Bangla when that is selected. Recovery is
 * not a dead end: besides reloading, it offers a self-contained calm
 * space (breathing + grounding + 999) that needs no app state.
 * Development builds also surface the error details.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { readStoredLanguage, translate } from '../i18n/LanguageContext';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  calmOpen: boolean;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, calmOpen: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    // Anything can be thrown, not just Error instances; normalize so
    // the fallback itself can never crash rendering the error.
    return {
      error:
        error instanceof Error
          ? error
          : new Error(typeof error === 'string' ? error : 'Unknown error'),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      'Render error caught by ErrorBoundary.',
      error,
      info.componentStack,
    );
  }

  private handleReload = () => {
    window.location.reload();
  };

  /** Remount the app without a full reload (transient failures). */
  private handleRetry = () => {
    this.setState({ error: null, calmOpen: false });
  };

  render() {
    if (!this.state.error) return this.props.children;
    const dev = import.meta.env.DEV;
    const language = readStoredLanguage();
    const t = (key: Parameters<typeof translate>[1]) =>
      translate(language, key);
    const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);
    return (
      <div
        role="alert"
        lang={language}
        className="min-h-dvh flex flex-col items-center justify-center px-6 py-12 text-center"
      >
        <div className="w-full max-w-sm flex flex-col gap-4">
          <p className="text-[11px] uppercase tracking-[0.22em] text-glow-300 font-medium">
            {t('error.eyebrow')}
          </p>
          <h1 className="text-2xl font-semibold text-mist-100">
            {t('error.title')}
          </h1>
          <p className="text-sm text-mist-300 leading-relaxed">
            {t('error.body')}
          </p>
          {/* Escape hatch: home link strips ?companion=1 so a
              chunk/render failure cannot loop; 999 always visible. */}
          <a
            href="tel:999"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-4 text-sm font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25"
          >
            {t('error.call999')}
          </a>
          <a
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-night-700/60 bg-night-900/70 px-4 text-sm font-semibold text-mist-100 hover:bg-night-850/60"
          >
            {tr('Go to home', 'হোমে যান')}
          </a>
          <button
            type="button"
            onClick={this.handleReload}
            className="rounded-2xl bg-glow-400 disabled:opacity-45 disabled:cursor-not-allowed text-on-accent font-semibold px-4 py-3.5 w-full hover:bg-glow-300 active:scale-[0.99] transition-transform"
          >
            {t('error.reload')}
          </button>
          <button
            type="button"
            onClick={this.handleRetry}
            className="rounded-2xl border border-night-700/60 bg-night-900/70 text-mist-100 font-semibold px-4 py-3.5 w-full hover:bg-night-850/60 active:scale-[0.99] transition-transform"
          >
            {tr('Try again without reloading', 'আবার লোড না করে চেষ্টা করুন')}
          </button>
          <button
            type="button"
            aria-expanded={this.state.calmOpen}
            onClick={() => this.setState((s) => ({ calmOpen: !s.calmOpen }))}
            className="rounded-2xl border border-glow-400/40 bg-glow-500/15 text-glow-300 font-semibold px-4 py-3.5 w-full hover:bg-glow-500/25"
          >
            {t('error.calm')}
          </button>
          {this.state.calmOpen && (
            <section
              aria-label={t('error.calmTitle')}
              className="rounded-3xl border border-night-700/60 bg-night-900/70 px-4 py-4 text-left"
            >
              <h2 className="font-display text-lg font-medium text-mist-50">
                {t('error.calmTitle')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-mist-300">
                {t('error.calmBody')}
              </p>
            </section>
          )}
          {dev && (
            <details className="max-w-full text-left">
              <summary className="cursor-pointer text-xs text-mist-300 hover:text-mist-100">
                {tr('Error details (development)', 'ত্রুটির বিবরণ (ডেভেলপমেন্ট)')}
              </summary>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-night-700/60 bg-night-850/60 p-3 text-xs text-mist-300">
                {this.state.error.message}
                {'\n'}
                {this.state.error.stack}
              </pre>
            </details>
          )}
        </div>
      </div>
    );
  }
}
