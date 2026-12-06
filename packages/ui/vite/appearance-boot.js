// Runs before the page paints, so a dark-mode choice never flashes white.
// Classic script, same origin: the Content Security Policy allows no inline script.
// Mirrors rootAttributes() in src/preferences/options.ts; preferences.test.ts holds them together.
(function () {
  var allowed = {
    mode: ['system', 'light', 'dark'],
    theme: ['indigo', 'blue', 'teal', 'violet', 'amber', 'rose', 'graphite'],
    font: ['inter', 'geist', 'plex', 'manrope', 'system'],
    density: ['comfortable', 'compact'],
    radius: ['sharp', 'default', 'round'],
    textSize: ['small', 'default', 'large'],
    motion: ['system', 'full', 'reduced', 'off'],
  };
  var stored = {};
  try {
    stored = JSON.parse(window.localStorage.getItem('aos.appearance.v1') || '{}') || {};
  } catch {
    stored = {};
  }
  var defaults = {
    mode: 'system',
    theme: 'indigo',
    font: 'inter',
    density: 'comfortable',
    radius: 'default',
    textSize: 'default',
    motion: 'system',
  };
  function choice(key) {
    var value = stored[key];
    return allowed[key].indexOf(value) >= 0 ? value : defaults[key];
  }
  function media(query) {
    return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  }
  var mode = choice('mode');
  if (mode === 'system') mode = media('(prefers-color-scheme: dark)') ? 'dark' : 'light';
  var motion = choice('motion');
  if (motion === 'system') motion = media('(prefers-reduced-motion: reduce)') ? 'reduced' : 'full';
  var root = document.documentElement;
  root.setAttribute('data-mode', mode);
  root.setAttribute('data-theme', choice('theme'));
  root.setAttribute('data-font', choice('font'));
  root.setAttribute('data-density', choice('density'));
  root.setAttribute('data-radius', choice('radius'));
  root.setAttribute('data-text', choice('textSize'));
  root.setAttribute('data-motion', motion);
})();
