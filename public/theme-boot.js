/* CSP-safe pre-paint bootstrap (external 'self' script — no unsafe-inline).
   Mirrors AppearanceContext.tsx and LanguageContext.tsx storage keys so
   first paint already has the saved theme, font size, theme-color, and lang. */
(function () {
  var META = {
    day: '#f7f8f4',
    night: '#101713',
    read: '#f4efe2',
    ocean: '#eef5f5',
    harbor: '#edf3f5',
    sage: '#f2f6ee',
    sand: '#f6f1ea',
    lavender: '#f4f1f9',
    rose: '#faf2f1',
    midnight: '#0c1424',
    moss: '#111a16',
    dusk: '#17131e',
  };
  var root = document.documentElement;
  var theme = null;
  var fontSize = 'normal';
  var accent = 'sage';
  var lang = 'en';
  try {
    var raw = localStorage.getItem('psw_appearance');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.theme === 'string' && Object.prototype.hasOwnProperty.call(META, parsed.theme)) {
          theme = parsed.theme;
        }
        if (parsed.fontSize === 'large' || parsed.fontSize === 'larger') {
          fontSize = parsed.fontSize;
        }
        if (
          parsed.accent === 'ocean' ||
          parsed.accent === 'clay' ||
          parsed.accent === 'teal' ||
          parsed.accent === 'lavender'
        ) {
          accent = parsed.accent;
        }
      }
    }
  } catch (_) {}
  if (!theme) {
    var dark = false;
    try {
      dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (_) {}
    theme = dark ? 'night' : 'day';
  }
  try {
    if (localStorage.getItem('psw_language') === 'bn') lang = 'bn';
  } catch (_) {}
  root.dataset.theme = theme;
  root.dataset.fontSize = fontSize;
  root.dataset.accent = accent;
  root.lang = lang;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', META[theme]);
})();
