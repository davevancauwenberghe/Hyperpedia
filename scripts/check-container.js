// Run only against the disposable fixture created by the container CI workflow.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim();
const base = 'http://127.0.0.1:18081';
async function healthy() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Container did not become healthy');
}
async function check() {
  const headers = { 'x-forwarded-host': 'hyperpedia.app', 'x-forwarded-proto': 'https' };
  // Never follow the production canonical URL from this disposable local test.
  const story = await fetch(base + '/posts/migration-story', { headers, redirect: 'manual' });
  assert.equal(story.status, 200);
  assert.match(await story.text(), /Original text/);
  const login = await fetch(base + '/login', {
    method: 'POST',
    headers,
    redirect: 'manual',
    body: new URLSearchParams({
      username: 'migration-admin',
      password: 'original-migration-password',
    }),
  });
  assert.equal(login.status, 302);
  const summary = JSON.parse(compose('exec', '-T', 'hyperpedia', 'node', 'scripts/check-data.js'));
  assert.deepEqual(summary, {
    stories: 1,
    replies: 1,
    curatedRoutes: 0,
    recognitions: 0,
    administrator: 'configured',
  });
  const jsonFiles = compose(
    'exec',
    '-T',
    'hyperpedia',
    'node',
    '-e',
    `
    const fs = require('node:fs');
    const crypto = require('node:crypto');
    console.log(JSON.stringify(fs.readdirSync('/data').filter(n => n.endsWith('.json')).sort().map(n => [n, crypto.createHash('sha256').update(fs.readFileSync('/data/' + n)).digest('hex')])));
  `,
  );
  return jsonFiles;
}
(async () => {
  await healthy();
  assert.equal(compose('port', 'hyperpedia', '8080'), '127.0.0.1:18081');
  assert.equal(compose('exec', '-T', 'hyperpedia', 'id', '-u'), '1000');
  const before = await check();
  compose('restart', 'hyperpedia');
  await healthy();
  assert.equal(await check(), before, 'Restart must preserve every data file byte-for-byte');
  // The hardened container (read-only root, no capabilities) must still write inside /data:
  // an atomic archive write plus a private backup.
  const headers = { 'x-forwarded-host': 'hyperpedia.app', 'x-forwarded-proto': 'https' };
  const login = await fetch(base + '/login', {
    method: 'POST',
    headers,
    redirect: 'manual',
    body: new URLSearchParams({
      username: 'migration-admin',
      password: 'original-migration-password',
    }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const editor = await (
    await fetch(base + '/admin/edit/migration-story', { headers: { ...headers, cookie } })
  ).text();
  const saved = await fetch(base + '/admin/edit/migration-story', {
    method: 'POST',
    headers: { ...headers, cookie },
    redirect: 'manual',
    body: new URLSearchParams({
      revision: editor.match(/name="revision" value="([^"]+)"/)[1],
      title: 'Original story',
      author: 'Onbekend',
      body: 'Edited inside the hardened container',
    }),
  });
  assert.equal(saved.status, 302);
  const story = await fetch(base + '/posts/migration-story', { headers, redirect: 'manual' });
  assert.match(await story.text(), /Edited inside the hardened container/);
  const files = compose('exec', '-T', 'hyperpedia', 'ls', '/data').split(/\s+/);
  assert.ok(files.includes('hyperpedia-posts.json.bak'), files.join(' '));
  console.log(
    'Container startup, private binding, original admin login, persistent data and writes in the hardened container: passed',
  );
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
