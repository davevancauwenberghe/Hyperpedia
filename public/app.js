const root = document.documentElement;
const themeToggle = document.querySelector('.theme-toggle');
// One button steps through day, night and OLED (true black); it shows the current theme.
const THEMES = {
  light: { name: 'dag', next: 'dark', color: '#efebe4' },
  dark: { name: 'nacht', next: 'oled', color: '#162026' },
  oled: { name: 'OLED', next: 'light', color: '#000000' },
};
const currentTheme = () => (THEMES[root.dataset.theme] ? root.dataset.theme : 'light');
let explicitTheme = Object.keys(THEMES).includes(window.hyperpediaStorage.get('theme'));

const syncThemeControl = () => {
  const theme = THEMES[currentTheme()];
  if (themeToggle) {
    const label = `Thema: ${theme.name}, wissel naar ${THEMES[theme.next].name}`;
    themeToggle.setAttribute('aria-label', label);
    themeToggle.setAttribute('title', label);
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.color);
};

syncThemeControl();
themeToggle?.addEventListener('click', () => {
  const next = THEMES[currentTheme()].next;
  root.dataset.theme = next;
  explicitTheme = true;
  window.hyperpediaStorage.set('theme', next);
  syncThemeControl();
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
  if (!explicitTheme) {
    root.dataset.theme = event.matches ? 'dark' : 'light';
    syncThemeControl();
  }
});

for (const control of document.querySelectorAll('select[data-reading-size]')) {
  control.value = root.dataset.readingSize || 'normal';
  control.addEventListener('change', () => {
    if (!['normal', 'large', 'extra'].includes(control.value)) return;
    root.dataset.readingSize = control.value;
    window.hyperpediaStorage.set('reading-size', control.value);
  });
}

for (const control of document.querySelectorAll('select[data-reading-width]')) {
  control.value = root.dataset.readingWidth || 'wide';
  control.addEventListener('change', () => {
    if (!['wide', 'focused'].includes(control.value)) return;
    root.dataset.readingWidth = control.value;
    window.hyperpediaStorage.set('reading-width', control.value);
  });
}

for (const carousel of document.querySelectorAll('[data-daily-stories]')) {
  const slides = [...carousel.querySelectorAll('.daily-story-slide')];
  const dots = [...carousel.querySelectorAll('.daily-story-dot')];
  const previous = carousel.querySelector('[data-daily-prev]');
  const next = carousel.querySelector('[data-daily-next]');
  if (slides.length < 2) continue;
  carousel.querySelector('.daily-story-controls').hidden = false;

  let activeIndex = Math.max(
    0,
    slides.findIndex((slide) => slide.classList.contains('is-active')),
  );

  const showStory = (nextIndex) => {
    activeIndex = (nextIndex + slides.length) % slides.length;
    slides.forEach((slide, index) => {
      const isActive = index === activeIndex;
      slide.classList.toggle('is-active', isActive);
      slide.hidden = !isActive;
      if (isActive) slide.removeAttribute('aria-hidden');
      else slide.setAttribute('aria-hidden', 'true');
    });
    dots.forEach((dot, index) => {
      dot.classList.toggle('is-active', index === activeIndex);
      if (index === activeIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  };

  dots.forEach((dot, index) => dot.addEventListener('click', () => showStory(index)));
  previous?.addEventListener('click', () => showStory(activeIndex - 1));
  next?.addEventListener('click', () => showStory(activeIndex + 1));
}

const openedPost = document.querySelector('[data-post-id]');
let readCounted = false;
function countRead() {
  if (!openedPost?.dataset.postId || readCounted || !window.hyperpediaStorage.consent()?.statistics)
    return;
  readCounted = true;
  const readUrl = `/posts/${encodeURIComponent(openedPost.dataset.postId)}/read`;
  fetch(readUrl, {
    method: 'POST',
    headers: { 'X-Hyperpedia-Consent': 'statistics' },
    credentials: 'omit',
    keepalive: true,
  }).catch(() => {});
}
countRead();
window.addEventListener('hyperpedia:consent', countRead);

const infoDialog = document.querySelector('[data-info-dialog]');
const openInfoButtons = document.querySelectorAll('[data-info-open]');
const closeInfoButtons = document.querySelectorAll('[data-info-close]');

if (infoDialog) {
  const openInfoDialog = () => {
    if (typeof infoDialog.showModal === 'function') infoDialog.showModal();
    else infoDialog.setAttribute('open', '');
  };
  const closeInfoDialog = () => infoDialog.close?.() || infoDialog.removeAttribute('open');

  openInfoButtons.forEach((button) => button.addEventListener('click', openInfoDialog));
  closeInfoButtons.forEach((button) => button.addEventListener('click', closeInfoDialog));
  infoDialog.addEventListener('click', (event) => {
    const rect = infoDialog.getBoundingClientRect();
    if (
      event.target === infoDialog &&
      (event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom)
    )
      closeInfoDialog();
  });
}

const storyActions = document.querySelector('[data-story-actions]');
if (storyActions) {
  storyActions.hidden = false;
  const link = storyActions.querySelector('[data-share-url]');
  const status = storyActions.querySelector('[data-action-status]');
  const showStatus = (message) => {
    status.textContent = message;
  };
  const copyLink = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(link.value);
      showStatus('Link gekopieerd.');
    } catch {
      link.hidden = false;
      link.focus();
      link.select();
      showStatus('Selecteer en kopieer de link hieronder.');
    }
  };
  storyActions.querySelector('[data-story-copy]').addEventListener('click', copyLink);
  const shareButton = storyActions.querySelector('[data-story-share]');
  shareButton.addEventListener('click', async () => {
    if (typeof navigator.share !== 'function') return copyLink();
    try {
      await navigator.share({
        title: document.querySelector('.story h1').textContent,
        url: link.value,
      });
    } catch (error) {
      if (error.name !== 'AbortError') showStatus('Delen lukt niet. Gebruik Link kopiëren.');
    }
  });
  storyActions.querySelector('[data-story-print]').addEventListener('click', () => window.print());
}

// Inside a reading route the replies are folded away. A link to one reply opens them, and so
// does printing, so a printed story always carries its replies.
const routeReplies = document.querySelector('[data-route-replies]');
if (routeReplies) {
  const openForHash = () => {
    let id = location.hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      return;
    }
    const target = id && document.getElementById(id);
    if (!target || !routeReplies.contains(target) || routeReplies.open) return;
    routeReplies.open = true;
    target.scrollIntoView();
  };
  openForHash();
  window.addEventListener('hashchange', openForHash);
  window.addEventListener('beforeprint', () => {
    routeReplies.open = true;
  });
}

// "Ik herken dit": sent in the background, remembered in this browser (like the reading list)
// so it is not sent twice, and the count updated. Without JavaScript the form posts and the
// server returns to the story.
const recognitionText = (count) =>
  count
    ? `${new Intl.NumberFormat('nl-BE').format(count)} ${count === 1 ? 'lezer herkent' : 'lezers herkennen'} dit`
    : 'Herken je je in dit verhaal?';
for (const form of document.querySelectorAll('form[data-recognize]')) {
  const id = form.dataset.recognize;
  const button = form.querySelector('button');
  const label = form.querySelector('[data-recognize-label]');
  const count = document.querySelector('[data-recognize-count]');
  const setPressed = (pressed) => {
    button.setAttribute('aria-pressed', String(pressed));
    if (pressed) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
    label.textContent = pressed ? 'Je herkent dit' : 'Ik herken dit';
  };
  if (window.hyperpediaStorage.recognized(id)) setPressed(true);
  // A cached page may predate this reader's own click; never show fewer than they saw.
  const seen = window.hyperpediaStorage.recognitionTotal(id);
  if (seen > Number(count.dataset.recognizeTotal)) count.textContent = recognitionText(seen);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.getAttribute('aria-pressed') === 'true') return;
    setPressed(true);
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const result = await response.json();
      if (!response.ok) throw new Error('Not counted');
      window.hyperpediaStorage.markRecognized(id);
      window.hyperpediaStorage.rememberRecognitionTotal(id, result.count);
      count.dataset.recognizeTotal = String(result.count);
      count.textContent = recognitionText(result.count);
    } catch {
      setPressed(false);
      count.textContent = 'Dat lukte niet. Probeer het later opnieuw.';
    }
  });
}

// "Nieuw" disappears for stories this browser has opened (see storage.js); after two weeks the
// server stops showing it to everyone. Cards added later by pagination are checked as well.
const openedStory = document.querySelector('[data-new-story]');
if (openedStory) window.hyperpediaStorage.markSeen(openedStory.dataset.newStory);
const hideSeenBadges = (root) => {
  const badges = root.querySelectorAll('.new-badge');
  if (!badges.length) return;
  const seen = window.hyperpediaStorage.seenStories();
  for (const badge of badges)
    if (seen.has(badge.closest('[data-story-id]')?.dataset.storyId)) badge.remove();
};
hideSeenBadges(document);
// Going back to a list restores it from the back/forward cache without running scripts again.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) hideSeenBadges(document);
});
// A story opened in another tab (shared only with consent) updates this list right away, and a
// tab that comes back into view checks again in case it missed the change.
window.addEventListener('storage', (event) => {
  if (event.key === window.hyperpediaStorage.seenKey || event.key === null)
    hideSeenBadges(document);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') hideSeenBadges(document);
});
// Pagination may replace the whole archive section after a fetch, so watch its stable parent
// rather than one grid.
const archiveRoot = document.querySelector('[data-post-grid]')?.closest('main');
if (archiveRoot)
  new MutationObserver(() => hideSeenBadges(archiveRoot)).observe(archiveRoot, {
    childList: true,
    subtree: true,
  });

// Story cards link to the story's own address, so the way back to a filtered or later archive
// page comes from the page the reader came from: same site, the archive, with a selection.
const backLink = document.querySelector('[data-back-link]');
if (backLink && !new URL(location.href).searchParams.has('from')) {
  try {
    const from = new URL(document.referrer);
    if (from.origin === location.origin && from.pathname === '/' && from.search) {
      backLink.href = from.pathname + from.search;
      backLink.querySelector('span').textContent = 'Terug naar je selectie';
    }
  } catch {
    // No referrer, or one that is not a URL: keep "Terug naar alle verhalen".
  }
}
