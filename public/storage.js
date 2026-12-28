// Only the consent decision and explicitly saved stories use durable storage by default.
(() => {
  const YEAR = 365 * 24 * 60 * 60 * 1000;
  const consentKey = 'hyperpedia-consent-v1';
  const preferenceKey = 'hyperpedia-preferences-v1';
  const sessionKey = 'hyperpedia-session-preferences-v1';
  // Which new stories this browser opened, so their "Nieuw" label can go. Only story IDs and
  // when they were opened, for at most 15 days (the label itself lasts 14). Durable only with
  // the preferences consent, otherwise for this browser session.
  const seenKey = 'hyperpedia-seen-v1';
  const sessionSeenKey = 'hyperpedia-session-seen-v1';
  const SEEN_FOR = 15 * 24 * 60 * 60 * 1000;
  // Stories this browser recognised ("Ik herken dit"), so the button stays pressed and is not
  // sent twice. Functional, like the reading list: only story IDs, for at most a year.
  const recognizedKey = 'hyperpedia-recognized-v1';
  // The total a reader saw right after recognising a story. A cached copy of the page can be up
  // to five minutes old, so this session never shows a lower number after a reload.
  const recognitionTotalsKey = 'hyperpedia-session-recognitions-v1';
  const cleanTotals = (value) =>
    Object.fromEntries(
      Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {})
        .filter(
          ([id, total]) =>
            id.length > 0 && id.length <= 200 && Number.isSafeInteger(total) && total > 0,
        )
        .slice(-200),
    );
  const allowed = {
    theme: ['light', 'dark', 'oled'],
    'reading-size': ['normal', 'large', 'extra'],
    'reading-width': ['wide', 'focused'],
    'reading-focus': ['true', 'false'],
    'reading-preferences-open': ['true', 'false'],
  };
  const read = (area, key) => {
    try {
      return JSON.parse(window[area].getItem(key) || 'null');
    } catch {
      return null;
    }
  };
  const remove = (area, key) => {
    try {
      window[area].removeItem(key);
    } catch {}
  };
  const write = (area, key, value) => {
    try {
      window[area].setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  const validConsent = (value) =>
    value?.version === 1 &&
    typeof value.preferences === 'boolean' &&
    typeof value.statistics === 'boolean' &&
    Number.isFinite(value.decidedAt) &&
    value.decidedAt <= Date.now() &&
    value.expiresAt === value.decidedAt + YEAR &&
    value.expiresAt > Date.now();
  const clean = (value) =>
    Object.fromEntries(
      Object.entries(value || {}).filter(
        ([key, option]) => Array.isArray(allowed[key]) && allowed[key].includes(option),
      ),
    );
  // A map of story ID to when, keeping only valid entries younger than maxAge.
  const cleanTimes = (value, maxAge, maxEntries) => {
    const now = Date.now();
    const entries = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return Object.fromEntries(
      Object.entries(entries)
        .filter(
          ([id, at]) =>
            id.length > 0 &&
            id.length <= 200 &&
            Number.isFinite(at) &&
            at <= now &&
            now - at < maxAge,
        )
        .slice(-maxEntries),
    );
  };
  const cleanSeen = (value) => cleanTimes(value, SEEN_FOR, 500);
  // Reads also write back, so expired or malformed entries never stay past their 15 days.
  const tidy = (area, key, clean) => {
    const entries = clean(read(area, key));
    if (Object.keys(entries).length) write(area, key, entries);
    else remove(area, key);
    return entries;
  };
  const tidySeen = (area, key) => tidy(area, key, cleanSeen);
  // Recognitions older than a year leave storage as well, not only the answer to a lookup.
  const cleanRecognized = (value) => cleanTimes(value, YEAR, 2000);
  // Withdrawing the preferences consent forgets everything it allowed to persist.
  const forgetPreferences = () => {
    remove('localStorage', preferenceKey);
    remove('localStorage', seenKey);
  };
  let choice = read('localStorage', consentKey);
  let ephemeralChoice = false;
  if (!validConsent(choice)) {
    choice = null;
    remove('localStorage', consentKey);
    forgetPreferences();
  }
  tidySeen('sessionStorage', sessionSeenKey);
  tidy('localStorage', recognizedKey, cleanRecognized);
  if (choice?.preferences) tidySeen('localStorage', seenKey);
  let preferences = clean(read('sessionStorage', sessionKey));
  if (choice?.preferences)
    preferences = {
      ...preferences,
      ...clean(read('localStorage', preferenceKey)),
    };
  const consent = () => {
    // Check shared consent before each optional operation, including the short
    // interval before another tab's storage event has reached this page.
    if (!ephemeralChoice) {
      const stored = read('localStorage', consentKey);
      choice = validConsent(stored) ? stored : null;
      if (!choice) remove('localStorage', consentKey);
      if (!choice?.preferences) forgetPreferences();
    }
    if (choice && !validConsent(choice)) {
      choice = null;
      remove('localStorage', consentKey);
      forgetPreferences();
    }
    return choice;
  };
  window.hyperpediaStorage = {
    year: YEAR,
    consent,
    get: (key) => preferences[key],
    set(key, value) {
      if (!Array.isArray(allowed[key]) || !allowed[key].includes(value)) return;
      const persistent = consent()?.preferences && !ephemeralChoice;
      if (persistent)
        preferences = {
          ...preferences,
          ...clean(read('localStorage', preferenceKey)),
        };
      preferences[key] = value;
      write('sessionStorage', sessionKey, preferences);
      if (persistent) write('localStorage', preferenceKey, preferences);
    },
    // The IDs of new stories this browser has opened.
    seenKey,
    seenStories() {
      const durable =
        consent()?.preferences && !ephemeralChoice ? tidySeen('localStorage', seenKey) : {};
      return new Set(Object.keys({ ...tidySeen('sessionStorage', sessionSeenKey), ...durable }));
    },
    markSeen(id) {
      if (typeof id !== 'string' || !id || id.length > 200) return;
      const now = Date.now();
      write(
        'sessionStorage',
        sessionSeenKey,
        cleanSeen({ ...read('sessionStorage', sessionSeenKey), [id]: now }),
      );
      if (consent()?.preferences && !ephemeralChoice)
        write('localStorage', seenKey, cleanSeen({ ...read('localStorage', seenKey), [id]: now }));
    },
    recognized(id) {
      return Object.hasOwn(tidy('localStorage', recognizedKey, cleanRecognized), id);
    },
    recognitionTotal(id) {
      return cleanTotals(read('sessionStorage', recognitionTotalsKey))[id] || 0;
    },
    rememberRecognitionTotal(id, total) {
      if (typeof id !== 'string' || !id || id.length > 200) return;
      write(
        'sessionStorage',
        recognitionTotalsKey,
        cleanTotals({ ...read('sessionStorage', recognitionTotalsKey), [id]: total }),
      );
    },
    markRecognized(id) {
      if (typeof id !== 'string' || !id || id.length > 200) return;
      write(
        'localStorage',
        recognizedKey,
        cleanRecognized({ ...read('localStorage', recognizedKey), [id]: Date.now() }),
      );
    },
    choose(preferencesAllowed, statisticsAllowed) {
      const now = Date.now();
      if (consent()?.preferences)
        preferences = {
          ...preferences,
          ...clean(read('localStorage', preferenceKey)),
        };
      choice = {
        version: 1,
        preferences: preferencesAllowed === true,
        statistics: statisticsAllowed === true,
        decidedAt: now,
        expiresAt: now + YEAR,
      };
      write('sessionStorage', sessionKey, preferences);
      const durable = write('localStorage', consentKey, choice);
      ephemeralChoice = !durable;
      if (choice.preferences && durable) {
        write('localStorage', preferenceKey, preferences);
        // Stories opened earlier in this session stay marked once consent is given.
        write(
          'localStorage',
          seenKey,
          cleanSeen({
            ...read('localStorage', seenKey),
            ...read('sessionStorage', sessionSeenKey),
          }),
        );
      } else forgetPreferences();
      window.dispatchEvent(new CustomEvent('hyperpedia:consent'));
      return durable;
    },
  };
  window.addEventListener('storage', (event) => {
    if (event.key !== consentKey && event.key !== null) return;
    const value = read('localStorage', consentKey);
    ephemeralChoice = false;
    choice = validConsent(value) ? value : null;
    if (!choice?.preferences) forgetPreferences();
    window.dispatchEvent(new CustomEvent('hyperpedia:consent'));
  });
})();
