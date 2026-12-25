const test = require('node:test');
const assert = require('node:assert/strict');
const { searchPosts, dateKey, storiesOfTheDay, isNewStory } = require('../src/archive');

test('search matches accents, separate words and reply content', () => {
  const posts = [
    {
      id: 'a',
      title: 'Een déjà vu',
      body: 'Rustiger ademen',
      labels: [],
      replies: [{ body: 'Er was ook spanning' }],
    },
    {
      id: 'b',
      title: 'Ander verhaal',
      body: 'Ademen',
      labels: [],
      replies: [],
    },
  ];
  assert.deepEqual(
    searchPosts(posts, 'DEJA  spanning ademen').map((post) => post.id),
    ['a'],
  );
  assert.deepEqual(searchPosts(posts, 'vu slaap'), []);
});

test('daily selection uses Brussels midnight rather than the server timezone', () => {
  assert.equal(dateKey(new Date('2026-10-11T22:05:00Z')), '2026-10-12');
  assert.equal(dateKey(new Date('2026-12-11T23:05:00Z')), '2026-12-12');
  const posts = Array.from({ length: 9 }, (_, i) => ({ id: String(i) }));
  assert.deepEqual(
    storiesOfTheDay(posts, new Date('2026-10-11T22:05:00Z')),
    storiesOfTheDay(posts, new Date('2026-10-12T09:00:00Z')),
  );
});

// Stories added since v0.9.0 come first, newest on top; the archive before that keeps title order.
const dated = [
  { id: 'old-b', title: 'Bram', created_at: '2026-10-14T21:40:41.594Z' },
  { id: 'old-a', title: 'Anna', created_at: '2026-07-20T13:11:12.524Z' },
  { id: 'legacy', title: 'Cas' },
  { id: 'broken', title: 'Aaron', created_at: 'geen datum' },
  { id: 'new-1', title: 'Zweten', created_at: '2027-01-05T10:00:00.000Z' },
  { id: 'new-2', title: 'Duizelig', created_at: '2027-02-01T10:00:00.000Z' },
  { id: 'new-3', title: 'Adem', created_at: '2027-02-01T10:00:00.000Z' },
].map((post) => ({ author: 'Naam', body: 'rust', labels: [], replies: [], ...post }));

test('the archive lists newly added stories first and keeps earlier stories alphabetical', () => {
  assert.deepEqual(
    searchPosts(dated, '').map((post) => post.id),
    ['new-3', 'new-2', 'new-1', 'broken', 'old-a', 'old-b', 'legacy'],
  );
  // Search keeps ranking by relevance, with ties in title order rather than by date.
  assert.deepEqual(
    searchPosts(dated, 'rust').map((post) => post.title),
    ['Aaron', 'Adem', 'Anna', 'Bram', 'Cas', 'Duizelig', 'Zweten'],
  );
});

test('a story counts as new for two weeks after it was added', () => {
  const [, , , , january, february] = dated;
  assert.equal(isNewStory(february, Date.parse('2027-02-10T10:00:00Z')), true);
  assert.equal(isNewStory(february, Date.parse('2027-02-15T09:59:59Z')), true);
  assert.equal(isNewStory(february, Date.parse('2027-02-15T10:00:00Z')), false);
  assert.equal(isNewStory(january, Date.parse('2027-02-10T10:00:00Z')), false);
  // Stories from before newest-first ordering never get the label, however recent.
  assert.equal(isNewStory(dated[0], Date.parse('2026-10-15T00:00:00Z')), false);
  assert.equal(isNewStory(dated[2]), false);
});
