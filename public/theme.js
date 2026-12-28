// Apply before the stylesheet paints; storage may be unavailable in private contexts.
(() => {
  const saved = window.hyperpediaStorage.get('theme');
  const readingSize = window.hyperpediaStorage.get('reading-size');
  document.documentElement.dataset.readingSize = ['normal', 'large', 'extra'].includes(readingSize)
    ? readingSize
    : 'normal';
  const readingWidth = window.hyperpediaStorage.get('reading-width');
  document.documentElement.dataset.readingWidth = readingWidth === 'focused' ? 'focused' : 'wide';
  // Focus mode hides the header and sidebar; applying it here avoids a visible jump.
  document.documentElement.dataset.readingFocus = String(
    window.hyperpediaStorage.get('reading-focus') === 'true',
  );
  // Day and night follow the system until the reader picks one; OLED (true black) is only ever
  // a choice of the reader's own.
  const theme = ['light', 'dark', 'oled'].includes(saved)
    ? saved
    : window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', { light: '#efebe4', dark: '#162026', oled: '#000000' }[theme]);
})();
