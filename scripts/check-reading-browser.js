const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launchBrowser } = require('./browser');
process.env.DATA_DIR = fs.mkdtempSync(os.tmpdir() + '/hyper-reading-ui-');
process.env.SESSION_SECRET = 'x'.repeat(32);
delete process.env.SITE_URL;
const store = require('../src/store');
const paragraphs = Array.from(
  { length: 24 },
  (_, i) =>
    `Alinea ${i + 1}. ` +
    'Dit is een bewaarde ervaring met meerdere zinnen om de leespositie op verschillende schermen te controleren. '.repeat(
      6,
    ),
);
store.saveAdmin('admin', 'safe-password');
store.savePosts(
  Array.from({ length: 40 }, (_, i) => ({
    id: `story-${i}`,
    title: `Verhaal ${String(i).padStart(2, '0')}`,
    author: 'Archiefnaam',
    body: paragraphs.join('\n\n'),
    labels: ['ademhaling', 'onrust'],
    replies: [
      {
        id: 'reply',
        author: 'Andere naam',
        body: 'Een gearchiveerde reactie.',
      },
      ...(i === 0
        ? [{ id: 'legacy /é%#"', author: 'Oude archiefnaam', body: 'Een geïmporteerde reactie.' }]
        : []),
    ],
  })),
);
const { server } = require('../src/server');
async function run() {
  let browser;
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await launchBrowser({ softwareGl: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const readRequests = [];
    context.on('request', (request) => {
      if (/\/posts\/[^/]+\/read$/.test(request.url())) readRequests.push(request.url());
    });
    await page.goto(base);
    assert.equal(await page.locator('[data-bookmark]').count(), 0);
    assert.equal(await page.locator('[data-personal-shelf]').count(), 0);
    await page.locator('[data-consent-reject]').click();
    // The page picker, its button, the page numbers and previous/next share one height.
    const pagerHeights = await page
      .locator('.pagination :is(select, button, .button, .page-link, .page-current)')
      .evaluateAll((items) => [...new Set(items.map((el) => el.getBoundingClientRect().height))]);
    assert.deepEqual(pagerHeights, [44]);
    await page.goto(base + '/posts/story-0');
    const schema = await page
      .locator('script[type="application/ld+json"]')
      .evaluate((el) => JSON.parse(el.textContent));
    await page.goto(schema.comment[1].url);
    assert.equal(await page.locator('.reply:target').count(), 1);
    await page.goto(schema.comment[1].author.url);
    await page.locator('.attribution-page .back-link').click();
    // Firefox applies :target a moment after the navigation commits; wait instead of sampling.
    await page.locator('.reply:target').waitFor();
    assert.equal(await page.locator('.reply:target').count(), 1);
    assert.equal(await page.locator('.reading-preferences').evaluate((el) => el.open), false);
    await page.locator('.reading-preferences summary').click();
    for (const selector of [
      '[data-bookmark]',
      '[data-focus-toggle]',
      '[data-story-share]',
      '[data-story-copy]',
      '[data-story-print]',
    ]) {
      assert.equal(await page.locator('.reading-preferences ' + selector).count(), 1);
    }
    assert.equal(
      await page
        .locator('progress, [data-progress-toggle], [data-story-resume], .reader-toolbar')
        .count(),
      0,
    );
    await page.locator('[data-bookmark]').click();
    await page.reload();
    assert.equal(await page.locator('.reading-preferences').evaluate((el) => el.open), true);
    assert.equal(await page.locator('[data-bookmark]').getAttribute('aria-pressed'), 'true');
    const otherTab = await context.newPage();
    await otherTab.goto(base + '/posts/story-0');
    await otherTab.locator('.reading-preferences summary').click();
    await otherTab.locator('[data-bookmark]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-bookmark]').getAttribute('aria-pressed') === 'false',
    );
    await otherTab.locator('[data-bookmark]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-bookmark]').getAttribute('aria-pressed') === 'true',
    );
    await otherTab.close();
    await page.locator('select[data-reading-width]').selectOption('focused');
    await page.locator('[data-focus-toggle]').click();
    assert.equal(await page.locator('.site-header').isVisible(), false);
    // Stored focus mode applies before paint on story pages, and never on other pages.
    const focusedStory = page.url();
    await page.reload();
    assert.equal(await page.locator('.site-header').isVisible(), false);
    assert.equal(await page.locator('[data-focus-toggle]').getAttribute('aria-pressed'), 'true');
    for (const route of ['/', '/leeslijst']) {
      await page.goto(base + route);
      assert.equal(await page.locator('.site-header').isVisible(), true, route);
      assert.equal(await page.locator('.site-footer').isVisible(), true, route);
    }
    await page.goto(focusedStory);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-focus-toggle]').getAttribute('aria-pressed'), 'false');
    await page.locator('.reading-preferences summary').click();
    await page.reload();
    assert.equal(await page.locator('.reading-preferences').evaluate((el) => el.open), false);
    await page.setViewportSize({ width: 390, height: 850 });
    await page.reload();
    assert.equal(await page.locator('.reading-preferences').evaluate((el) => el.open), false);
    await page.locator('.reading-preferences summary').click();
    await page.reload();
    assert.equal(await page.locator('.reading-preferences').evaluate((el) => el.open), true);
    assert.equal(await page.locator('select[data-reading-width]').inputValue(), 'focused');
    await page.locator('.body p').nth(12).scrollIntoViewIfNeeded();
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('hyperpedia-reading-v2')),
    );
    assert.deepEqual(Object.keys(saved).sort(), ['saved', 'version']);
    assert.deepEqual(Object.keys(saved.saved[0]).sort(), ['id', 'savedAt', 'title']);
    assert.equal(readRequests.length, 0, 'No counter requests before statistics consent');
    assert.equal(
      await page.evaluate(() => localStorage.getItem('hyperpedia-preferences-v1')),
      null,
    );
    await page.goto(base + '/leeslijst');
    await page.locator('[data-saved-list] a').waitFor();
    assert.match(
      await page.locator('[data-library-note]').textContent(),
      /browser en dit browserprofiel/,
    );
    assert.equal(await page.locator('[data-continue-list]').count(), 0);
    assert.equal(await page.locator('[data-saved-list] a').getAttribute('href'), '/posts/story-0');
    await page.goto(base + '/privacy');
    await page.locator('[name="preferences"]').check();
    await page.getByRole('button', { name: 'Keuze opslaan' }).click();
    const choice = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('hyperpedia-consent-v1')),
    );
    assert.equal(choice.expiresAt - choice.decidedAt, 365 * 24 * 3600 * 1000);
    assert.equal(choice.preferences, true);
    assert.equal(choice.statistics, false);
    const fresh = await context.newPage();
    await fresh.goto(base + '/posts/story-0');
    assert.equal(await fresh.locator('.reading-preferences').evaluate((el) => el.open), true);
    assert.equal(await fresh.locator('[data-consent-banner]').isVisible(), false);
    const counted = fresh.waitForRequest((request) =>
      /\/posts\/story-0\/read$/.test(request.url()),
    );
    await page.locator('[name="statistics"]').check();
    await page.getByRole('button', { name: 'Keuze opslaan' }).click();
    const trackedRequest = await counted;
    assert.equal(trackedRequest.headers()['x-hyperpedia-consent'], 'statistics');
    assert.equal(trackedRequest.headers().cookie, undefined);
    await page.getByRole('button', { name: 'Alles weigeren' }).click();
    await fresh.waitForFunction(
      () => JSON.parse(localStorage.getItem('hyperpedia-consent-v1')).statistics === false,
    );
    const afterRevocation = readRequests.length;
    await fresh.goto(base + '/posts/story-1');
    assert.equal(readRequests.length, afterRevocation);
    assert.equal(
      await page.evaluate(() => localStorage.getItem('hyperpedia-preferences-v1')),
      null,
    );
    await fresh.close();
    // Invalid saved entries and deleted stories cannot break the current list.
    await page.evaluate(() => {
      const savedAt = Date.now();
      localStorage.setItem(
        'hyperpedia-reading-v2',
        JSON.stringify({
          version: 2,
          saved: [
            { id: 'story-3', title: '<img src=x onerror=alert(1)>', savedAt },
            { id: 'deleted', title: 'Verwijderd verhaal', savedAt },
            { id: '\ud800', title: 'Ongeldige link', savedAt },
            // Saved while the device clock ran an hour ahead.
            { id: 'story-2', title: 'Klok liep voor', savedAt: savedAt + 3600_000 },
          ],
        }),
      );
    });
    await page.goto(base + '/leeslijst');
    // Saved entries render from storage at once; the catalog then marks deleted stories.
    await page.locator('[data-saved-list][data-catalog="loaded"]').waitFor();
    assert.equal(await page.locator('[data-saved-list] img').count(), 0);
    assert.match(await page.locator('[data-saved-list]').textContent(), /niet meer beschikbaar/);
    const clamped = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('hyperpedia-reading-v2')).saved.find(
        (entry) => entry.id === 'story-2',
      ),
    );
    assert.ok(clamped && clamped.savedAt <= Date.now(), 'Clock skew keeps the entry, clamped');
    await page.route('**/leeslijst/catalogus.json', (route) => route.abort());
    await page.reload();
    await page.waitForFunction(() =>
      document.querySelector('[data-library-status]').textContent.includes('actuele verhalenlijst'),
    );
    assert.equal(await page.locator('[data-remove-bookmark]').count(), 3);
    assert.equal(await page.locator('[data-saved-list] img').count(), 0);
    assert.equal(
      await page.locator('[data-saved-list] a').first().textContent(),
      '<img src=x onerror=alert(1)>',
    );
    await page.unroute('**/leeslijst/catalogus.json');
    const stalledContext = await browser.newContext();
    await stalledContext.addInitScript(() => {
      const now = Date.now();
      localStorage.setItem(
        'hyperpedia-consent-v1',
        JSON.stringify({
          version: 1,
          preferences: false,
          statistics: false,
          decidedAt: now,
          expiresAt: now + 365 * 24 * 3600 * 1000,
        }),
      );
      localStorage.setItem(
        'hyperpedia-reading-v2',
        JSON.stringify({
          version: 2,
          saved: [{ id: 'story-0', title: 'Bewaard verhaal', savedAt: now }],
        }),
      );
    });
    const stalledPage = await stalledContext.newPage();
    await stalledPage.clock.install();
    await stalledPage.route('**/leeslijst/catalogus.json', () => {});
    await stalledPage.goto(base + '/leeslijst');
    await stalledPage.locator('[data-remove-bookmark]').waitFor();
    assert.equal(
      await stalledPage.locator('[data-saved-list] a').getAttribute('href'),
      '/posts/story-0',
      'Saved stories are usable before the catalog answers',
    );
    await stalledPage.clock.runFor(8001);
    await stalledPage.locator('[data-saved-list][data-catalog="failed"]').waitFor();
    assert.equal(
      await stalledPage.locator('[data-saved-list] a').getAttribute('href'),
      '/posts/story-0',
    );
    assert.match(
      await stalledPage.locator('[data-library-status]').textContent(),
      /actuele verhalenlijst/,
    );
    await stalledPage.locator('[data-remove-bookmark]').click();
    assert.equal(await stalledPage.locator('[data-remove-bookmark]').count(), 0);
    await stalledPage.unrouteAll({ behavior: 'ignoreErrors' });
    await stalledContext.close();
    await page.locator('[data-clear-library]').click();
    await page.locator('[data-cancel-clear]').click();
    assert.equal(await page.locator('[data-remove-bookmark]').count(), 3);
    await page.locator('[data-clear-library]').click();
    await page.locator('[data-confirm-clear]').click();
    assert.equal(await page.locator('[data-remove-bookmark]').count(), 0);
    const independent = await browser.newContext();
    const independentPage = await independent.newPage();
    await independentPage.goto(base + '/leeslijst');
    await independentPage.locator('[data-library-controls]').waitFor();
    assert.equal(await independentPage.locator('[data-remove-bookmark]').count(), 0);
    await independent.close();
    // Expired consent and bookmarks are purged; optional features stay off.
    await page.evaluate(() => {
      const year = 365 * 24 * 3600 * 1000;
      const decidedAt = Date.now() - year - 1000;
      localStorage.setItem(
        'hyperpedia-consent-v1',
        JSON.stringify({
          version: 1,
          preferences: true,
          statistics: true,
          decidedAt,
          expiresAt: decidedAt + year,
        }),
      );
      localStorage.setItem('hyperpedia-preferences-v1', JSON.stringify({ theme: 'dark' }));
      localStorage.setItem(
        'hyperpedia-reading-v2',
        JSON.stringify({
          version: 2,
          saved: [{ id: 'story-0', title: 'Verhaal 00', savedAt: decidedAt }],
        }),
      );
    });
    await page.goto(base + '/leeslijst');
    await page.locator('[data-library-controls]').waitFor();
    assert.equal(await page.locator('[data-remove-bookmark]').count(), 0);
    assert.equal(await page.locator('[data-consent-banner]').isVisible(), true);
    assert.equal(
      await page.evaluate(() => localStorage.getItem('hyperpedia-preferences-v1')),
      null,
    );
    await page.locator('[data-consent-reject]').click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log(
      'Unified controls, disclosure persistence, bookmarks, consent, expiry and clearing: passed',
    );
    const routeUrl = (await (await page.request.get(base + '/leesroutes')).text()).match(
      /class="path-card" href="([^"]+)"/,
    )[1];
    const routeStoryUrl = (await (await page.request.get(base + routeUrl)).text()).match(
      /<a class="button" href="([^"]+)">Begin de leesroute/,
    )[1];
    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto(base + routeStoryUrl);
    assert.equal((await page.locator('.route-step').textContent()).trim(), 'Verhaal 1 van 5');
    assert.equal(await page.locator('.route-list a[aria-current="page"]').count(), 1);
    assert.equal(await page.locator('.related-stories').count(), 0);
    // The next step follows the story text directly; the replies wait behind a summary.
    const routeLayout = await page.evaluate(() => {
      const top = (selector) =>
        document.querySelector(selector).getBoundingClientRect().top + scrollY;
      return {
        textEnd: document.querySelector('#story-text').getBoundingClientRect().bottom + scrollY,
        next: top('.path-context'),
        replies: top('[data-route-replies]'),
      };
    });
    assert.ok(
      routeLayout.next > routeLayout.textEnd && routeLayout.next - routeLayout.textEnd < 200,
      JSON.stringify(routeLayout),
    );
    assert.ok(routeLayout.replies > routeLayout.next, JSON.stringify(routeLayout));
    assert.equal(await page.locator('.reply').first().isVisible(), false);
    await page.locator('[data-route-replies] summary').click();
    assert.equal(await page.locator('.reply').first().isVisible(), true);
    // A link to one reply inside a route opens the folded replies and shows that reply.
    await page.goto(base + routeStoryUrl + new URL(schema.comment[1].url).hash);
    await page.locator('.reply:target').waitFor();
    assert.equal(await page.locator('[data-route-replies]').evaluate((el) => el.open), true);
    assert.equal(
      await page
        .locator('.reply:target')
        .evaluate((el) => el.getBoundingClientRect().top < innerHeight),
      true,
    );
    await page.goto(base + routeStoryUrl);
    await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
    assert.equal(await page.locator('[data-route-replies]').evaluate((el) => el.open), true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log('Reading route steps, folded replies and reply links: passed');
    const paths = [
      '/',
      '/posts/story-0',
      routeStoryUrl,
      '/leeslijst',
      '/leesroutes',
      routeUrl,
      '/bronvermelding/story-0',
      '/login',
      '/privacy',
    ];
    for (const width of [320, 390, 650, 768, 1024, 1440, 1920, 2560, 3440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const path of paths) {
        await page.goto(base + path);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
          false,
          `${path} overflows at ${width}px`,
        );
        if (path === '/privacy') {
          const widths = await page.evaluate(() => ({
            main: document.querySelector('main').getBoundingClientRect().width,
            privacy: document.querySelector('.privacy-page').getBoundingClientRect().width,
          }));
          assert.ok(
            Math.abs(widths.main - widths.privacy) < 1,
            'Privacy must use the shared page width',
          );
          assert.equal(await page.locator('.privacy-details').evaluate((el) => el.open), false);
          await page.locator('.privacy-details summary').click();
          assert.equal(await page.locator('.storage-table').isVisible(), true);
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
            false,
            `Expanded privacy details overflow at ${width}px`,
          );
        }
      }
    }
    // A failed login shows its message with readable contrast in both themes.
    await page.goto(base + '/login');
    await page.locator('input[name="username"]').fill('admin');
    await page.locator('input[name="password"]').fill('wrong-password');
    await page.getByRole('button', { name: 'Inloggen', exact: true }).click();
    for (const theme of ['light', 'dark']) {
      const ratio = await page.locator('.login-error').evaluate((el, value) => {
        document.documentElement.dataset.theme = value;
        // A canvas turns any computed colour notation (rgb, color(), oklab) into sRGB bytes.
        const context = document.createElement('canvas').getContext('2d');
        const channels = (color) => {
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const luminance = (color) => {
          const [r, g, b] = channels(color).map((byte) => {
            const v = byte / 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const style = getComputedStyle(el);
        const [light, dark] = [luminance(style.color), luminance(style.backgroundColor)].sort(
          (a, b) => b - a,
        );
        return (light + 0.05) / (dark + 0.05);
      }, theme);
      assert.ok(ratio >= 4.5, `Login error contrast is ${ratio.toFixed(2)} in the ${theme} theme`);
    }
    await page.locator('input[name="username"]').fill('admin');
    await page.locator('input[name="password"]').fill('safe-password');
    await page.getByRole('button', { name: 'Inloggen', exact: true }).click();
    await page.waitForURL('**/admin');
    const id = routeUrl.split('/').pop();
    for (const width of [320, 390, 768, 1440, 2560]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${base}/admin/leesroutes?id=${id}`);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
        false,
        `Editor overflows at ${width}px`,
      );
    }
    await page.locator('input[name="title"]').fill('Mijn selectie');
    await page.locator('select[name="post1"]').selectOption('story-5');
    await page.locator('select[name="post2"]').selectOption('story-3');
    await page.locator('select[name="post3"]').selectOption('story-1');
    await page.locator('select[name="post4"]').selectOption('');
    await page.locator('select[name="post5"]').selectOption('');
    await page.getByRole('button', { name: 'Leesroute opslaan' }).click();
    await page.waitForURL('**/admin/leesroutes?id=*');
    await page.goto(base + routeUrl);
    assert.equal(await page.locator('.path-stories h2').first().textContent(), 'Verhaal 05');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(base + '/leesroutes');
    assert.equal(
      await page
        .locator('.path-card')
        .first()
        .evaluate((el) => getComputedStyle(el).transitionDuration),
      '0s',
    );
    assert.equal(
      await page
        .locator('.path-card')
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
      'none',
    );
    console.log('Nine responsive widths, author pages, route editor and reduced motion: passed');
    assert.deepEqual(errors, []);
    const blocked = await browser.newContext({
      viewport: { width: 390, height: 850 },
    });
    await blocked.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage'])
        Object.defineProperty(window, name, {
          get() {
            throw new Error('Blocked');
          },
        });
    });
    const blockedPage = await blocked.newPage();
    blockedPage.on('pageerror', (error) => errors.push(error.message));
    await blockedPage.goto(base + '/posts/story-0');
    await blockedPage.locator('[data-consent-reject]').click();
    await blockedPage.locator('.reading-preferences summary').click();
    await blockedPage.locator('[data-bookmark]').click();
    assert.equal(await blockedPage.locator('[data-bookmark]').getAttribute('aria-pressed'), 'true');
    assert.match(
      await blockedPage.locator('[data-reading-status]').textContent(),
      /alleen op deze pagina/,
    );
    await blockedPage.locator('[data-focus-toggle]').click();
    assert.equal(
      await blockedPage.locator('[data-focus-toggle]').getAttribute('aria-pressed'),
      'true',
    );
    await blockedPage.keyboard.press('Escape');
    await blockedPage.goto(base + '/privacy');
    await blockedPage.locator('[data-privacy-form] [data-consent-reject]').click();
    assert.match(
      await blockedPage.locator('[data-privacy-status]').textContent(),
      /alleen voor deze pagina/,
    );
    assert.deepEqual(errors, []);
    await blocked.close();
    const plain = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 850 },
    });
    const plainPage = await plain.newPage();
    await plainPage.goto(base + '/posts/story-0');
    assert.ok((await plainPage.locator('.body').textContent()).includes('Alinea 24'));
    assert.equal(await plainPage.locator('[data-bookmark]').isVisible(), false);
    assert.equal(await plainPage.locator('[data-consent-banner]').isVisible(), false);
    await plainPage.goto(base + routeUrl);
    assert.equal(await plainPage.locator('.path-number').count(), 3);
    await plainPage.goto(base + '/privacy');
    assert.match(await plainPage.locator('noscript').textContent(), /JavaScript is uitgeschakeld/);
    console.log('Unavailable storage and no-JavaScript reading: passed');
    await plain.close();
    // "Nieuw" disappears once a story is opened: for this session without consent, and for later
    // visits as well with consent. The server keeps showing it to everyone else.
    const added = new Date().toISOString();
    store.savePosts([
      ...store.allPosts(),
      {
        id: 'story-new',
        title: 'Een nieuw verhaal',
        author: 'Nieuwe naam',
        body: 'Net toegevoegd.',
        labels: ['onrust'],
        replies: [],
        created_at: added,
        updated_at: added,
      },
    ]);
    const newBadge = '.stories-index [data-story-id="story-new"] .new-badge';
    const visitor = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const reader = await visitor.newPage();
    reader.on('pageerror', (error) => errors.push(error.message));
    await reader.goto(base);
    await reader.locator('[data-consent-reject]').click();
    assert.equal(await reader.locator(newBadge).count(), 1);
    await reader.goto(base + '/posts/story-new');
    // Back to the list, possibly from the back/forward cache: the label is gone.
    await reader.goBack();
    await reader.locator(newBadge).waitFor({ state: 'detached' });
    await reader.goto(base);
    assert.equal(await reader.locator(newBadge).count(), 0);
    // Pagination that fetches another page replaces the whole archive section; the label stays
    // gone when the first page comes back.
    await reader.locator('[data-page-links] a.page-link').last().click();
    await reader.waitForURL(/[?&]page=/);
    await reader.locator('[data-page-links] a.page-link', { hasText: /^1$/ }).click();
    await reader.waitForURL((url) => !url.searchParams.has('page'));
    await reader.locator('.stories-index [data-story-id="story-new"]').waitFor();
    assert.equal(await reader.locator(newBadge).count(), 0);
    // A new tab is a new session; without consent nothing was kept.
    const laterTab = await visitor.newPage();
    await laterTab.goto(base);
    assert.equal(await laterTab.locator(newBadge).count(), 1);
    await visitor.close();
    const consenting = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const first = await consenting.newPage();
    await first.goto(base);
    await first.locator('[data-consent-accept]').click();
    assert.equal(await first.locator(newBadge).count(), 1);
    // Opening the story in another tab drops the label in this one without a reload.
    const second = await consenting.newPage();
    await second.goto(base + '/posts/story-new');
    await first.locator(newBadge).waitFor({ state: 'detached' });
    const later = await consenting.newPage();
    await later.goto(base);
    await later.locator('[data-post-grid]').waitFor();
    assert.equal(await later.locator(newBadge).count(), 0);
    assert.match(
      await later.evaluate(() => localStorage.getItem('hyperpedia-seen-v1')),
      /"story-new":\d+/,
    );
    await consenting.close();
    assert.deepEqual(errors, []);
    console.log('"Nieuw" until opened, per session or with consent across visits: passed');
    // "Ik herken dit": counted once, remembered in this browser, shown on the card; it also
    // works as a plain form without JavaScript.
    const recognising = await browser.newContext({ viewport: { width: 390, height: 850 } });
    const recogniser = await recognising.newPage();
    recogniser.on('pageerror', (error) => errors.push(error.message));
    await recogniser.goto(base + '/posts/story-2');
    await recogniser.locator('[data-consent-reject]').click();
    const button = recogniser.locator('.recognize-button');
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    // Right after the story text, before the replies.
    assert.ok(
      await recogniser.evaluate(
        () =>
          document.querySelector('.recognize').getBoundingClientRect().top <
          document.querySelector('.replies').getBoundingClientRect().top,
      ),
    );
    await button.click();
    await recogniser
      .locator('[data-recognize-count]', { hasText: '1 lezer herkent dit' })
      .waitFor();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal((await button.textContent()).trim(), 'Je herkent dit');
    // Pressed means done: another click sends nothing.
    await button.click({ force: true });
    assert.equal(
      (await recogniser.locator('[data-recognize-count]').textContent()).trim(),
      '1 lezer herkent dit',
    );
    // A cached page from before the click (here: the total reset on the server) still shows
    // the number this reader saw.
    store.setRecognitionCount('story-2', 0);
    await recogniser.reload();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(
      (await recogniser.locator('[data-recognize-count]').textContent()).trim(),
      '1 lezer herkent dit',
    );
    store.setRecognitionCount('story-2', 1);
    await recogniser.goto(base + '/?q=Verhaal%2002');
    // Look in the search results only: on some dates story-2 is also one of the stories of the
    // day above them, with a card of its own.
    assert.equal(
      await recogniser
        .locator('[data-post-grid] > [data-story-id="story-2"] .card-recognitions .visually-hidden')
        .textContent(),
      '1 lezer herkent dit',
    );
    await recognising.close();
    const formOnly = await browser.newContext({ javaScriptEnabled: false });
    const formPage = await formOnly.newPage();
    await formPage.goto(base + '/posts/story-3');
    await formPage.locator('.recognize-button').click();
    await formPage.waitForURL('**/posts/story-3#herkenning');
    assert.equal(
      (await formPage.locator('[data-recognize-count]').textContent()).trim(),
      '1 lezer herkent dit',
    );
    await formOnly.close();
    assert.deepEqual(errors, []);
    console.log('"Ik herken dit" with and without JavaScript, remembered and on cards: passed');
    await context.close();
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
