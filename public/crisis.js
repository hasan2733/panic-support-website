/*
 * Data-saver crisis page bootstrap (#388). External file because the
 * site CSP forbids inline scripts. No network requests: language
 * choice and the data-saver preference live in localStorage only,
 * shared with the full app (psw_language / psw_data_saver).
 */
(function () {
  var lang = 'en';
  try {
    if (localStorage.getItem('psw_language') === 'bn') lang = 'bn';
  } catch (e) { /* storage unavailable: English, toggle still works */ }
  document.documentElement.dataset.lang = lang;
  document.documentElement.lang = lang;

  function apply(next) {
    lang = next;
    document.documentElement.dataset.lang = next;
    document.documentElement.lang = next;
    document.title =
      next === 'bn'
        ? 'সংকটে সাহায্য — শুধু লেখা · Panic Support'
        : 'Crisis help — text only · Panic Support';
    var en = document.getElementById('lang-en');
    var bn = document.getElementById('lang-bn');
    if (en) en.setAttribute('aria-pressed', String(next === 'en'));
    if (bn) bn.setAttribute('aria-pressed', String(next === 'bn'));
    try {
      localStorage.setItem('psw_language', next);
    } catch (e) { /* toggle still applies for this visit */ }
  }

  document.addEventListener('DOMContentLoaded', function () {
    apply(lang);
    var en = document.getElementById('lang-en');
    var bn = document.getElementById('lang-bn');
    if (en) en.addEventListener('click', function () { apply('en'); });
    if (bn) bn.addEventListener('click', function () { apply('bn'); });
    var off = document.getElementById('turn-off');
    if (off) {
      off.addEventListener('click', function () {
        try {
          var raw = localStorage.getItem('psw_data_saver');
          var pref = raw ? JSON.parse(raw) : {};
          pref.on = false;
          localStorage.setItem('psw_data_saver', JSON.stringify(pref));
        } catch (e) { /* still leave to the full app */ }
        window.location.href = '/';
      });
    }
  });
})();
