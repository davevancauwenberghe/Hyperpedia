const test = require('node:test');
const assert = require('node:assert/strict');
const { layout } = require('../src/layout');

test('the header marks the current page, and the routes section on a route', () => {
  const nav = (canonicalPath) => {
    const html = layout('Titel', '<p>Inhoud</p>', { canonicalPath });
    const link = (href) =>
      html.match(new RegExp(`<a class="nav-button[^"]*" href="${href}"[^>]*>`))[0];
    return { routes: link('/leesroutes'), library: link('/leeslijst') };
  };
  assert.match(nav('/leesroutes').routes, /aria-current="page"/);
  assert.doesNotMatch(nav('/leesroutes').library, /aria-current/);
  assert.match(nav('/leesroutes/eerste-stappen').routes, /aria-current="true"/);
  assert.match(nav('/leeslijst').library, /aria-current="page"/);
  for (const path of ['/', '/posts/abc', '/leesroutes-oud']) {
    const { routes, library } = nav(path);
    assert.doesNotMatch(routes + library, /aria-current/, path);
  }
});
