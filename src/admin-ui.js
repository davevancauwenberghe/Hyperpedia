const crypto = require('node:crypto');
const { escapeHtml } = require('./html');
const { icon } = require('./icons');
const { layout } = require('./layout');
const { send } = require('./http');
const { getSiteUrl } = require('./origin');
const { MAX_RECOGNITIONS } = require('./recognitions');

function loginPage(message = '') {
  return `<section class="login-hero"><div><p class="eyebrow">Beheer</p><h1>Beheerlogin</h1><p>Log in om het Hyperpedia-archief aan te vullen, verhalen bij te werken en reacties te beheren.</p></div><div class="login-card stack">${message ? `<p class="login-error" role="alert">${escapeHtml(message)}</p>` : ''}<form method="post" action="/login" class="stack"><label>Gebruikersnaam<input name="username" autocomplete="username" required></label><label>Wachtwoord<input name="password" type="password" autocomplete="current-password" required></label><label class="checkbox-field"><input type="checkbox" name="remember" value="yes"> 7 dagen aangemeld blijven (gebruikt een cookie)</label><button>Inloggen</button></form></div></section>`;
}
function loginPageOptions(req) {
  return { canonicalPath: '/login', siteUrl: getSiteUrl(req), robots: 'noindex, nofollow' };
}
// `values` refills a new story's form after a rejected attempt; `duplicates` are stories
// with the same title, shown with a box to tick when it really is another story.
// `recognitions` is the story's current "Ik herken dit" total; the form sends it back as
// `recognitionsWas`, so saving a text edit never undoes a reader's click made meanwhile.
function adminPostForm(post = null, { values = post, duplicates = [], recognitions = 0 } = {}) {
  const editing = Boolean(post);
  const v = values || {};
  const labels = Array.isArray(v.labels) ? v.labels.join(', ') : v.labels || '';
  const heading = editing || duplicates.length ? 'h1' : 'h2';
  const warning = duplicates.length
    ? `<div class="duplicate-warning field-wide" role="alert"><p><strong>Deze titel staat al in het archief.</strong> Kijk na of het om hetzelfde verhaal gaat:</p><ul>${duplicates.map((item) => `<li><a href="/posts/${encodeURIComponent(item.id)}" target="_blank" rel="noopener">${escapeHtml(item.title)}<span class="visually-hidden"> (opent in een nieuw tabblad)</span></a> · ${escapeHtml(item.author)}</li>`).join('')}</ul><label class="checkbox-field"><input type="checkbox" name="allowDuplicateTitle" value="yes"> Toch toevoegen: dit is een ander verhaal met dezelfde titel</label></div>`
    : '';
  return `<section class="panel admin-form-panel"><${heading}>${editing ? 'Verhaal bewerken' : 'Nieuw verhaal toevoegen'}</${heading}><form method="post" action="${editing ? `/admin/edit/${encodeURIComponent(post.id)}` : '/admin/posts'}" class="stack editor-grid">${editing ? `<input type="hidden" name="revision" value="${postRevision(post)}">` : ''}${warning}<label class="field-wide">Titel<input name="title" value="${escapeHtml(v.title || '')}" maxlength="300" required></label><label>Naam oorspronkelijke auteur<input name="author" value="${escapeHtml(v.author || '')}" maxlength="200" required></label><label><span>Labels <small>komma-gescheiden</small></span><input name="labels" value="${escapeHtml(labels)}" placeholder="ademhaling, duizeligheid, geruststelling" maxlength="2000"></label>${recognitionField(v.recognitions ?? recognitions, editing ? recognitions : null)}<label class="field-wide">Forumtekst<textarea name="body" rows="14" required>${escapeHtml(v.body || '')}</textarea></label><div class="form-actions field-wide"><button>${editing ? 'Bijwerken' : 'Opslaan'}</button>${editing ? `<a class="button secondary" href="/posts/${encodeURIComponent(post.id)}">Annuleren</a>` : duplicates.length ? '<a class="button secondary" href="/admin">Annuleren</a>' : ''}</div></form></section>`;
}

function recognitionField(value, was, id = 'story-recognitions') {
  return `<label for="${id}"><span>Herkenningen <small>“Ik herken dit”, bijvoorbeeld de likes van het forum</small></span><input id="${id}" type="number" name="recognitions" min="0" max="${MAX_RECOGNITIONS}" step="1" inputmode="numeric" value="${escapeHtml(String(value ?? 0))}"></label>${was === null ? '' : `<input type="hidden" name="recognitionsWas" value="${escapeHtml(String(was))}">`}`;
}

const dateFormat = new Intl.DateTimeFormat('nl-BE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
// Every story at a glance, newest first, with its counts and the actions an administrator
// needs: open, edit, delete and set the "Ik herken dit" total.
function adminStoriesPage({ stories, total, q, page, pages, reads, recognitions, back }) {
  const pageLink = (number) =>
    `/admin/verhalen?${new URLSearchParams({ ...(q ? { q } : {}), ...(number > 1 ? { page: String(number) } : {}) })}`.replace(
      /\?$/,
      '',
    );
  const rows = stories
    .map((post, index) => {
      const count = recognitions(post.id);
      const replies = post.replies.length;
      const read = reads.get(post.id) || 0;
      const added = Date.parse(post.created_at);
      return `<li class="admin-story" id="verhaal-${escapeHtml(post.id)}"><div class="admin-story-main"><h2><a href="/posts/${encodeURIComponent(post.id)}">${escapeHtml(post.title)}</a></h2><p class="admin-story-meta">${escapeHtml(post.author)} · ${Number.isFinite(added) ? `toegevoegd ${dateFormat.format(added)}` : 'datum onbekend'} · ${replies} ${replies === 1 ? 'reactie' : 'reacties'} · ${formatNumber(read)} keer gelezen</p>${post.labels.length ? `<p class="labels">${post.labels.map((label) => `<span class="label">${escapeHtml(label)}</span>`).join('')}</p>` : ''}</div><form class="admin-recognitions" method="post" action="/admin/herkenningen/${encodeURIComponent(post.id)}"><input type="hidden" name="back" value="${escapeHtml(back)}">${recognitionField(count, count, `recognitions-${index + 1}`)}<button class="secondary" type="submit">Opslaan</button></form><div class="admin-story-actions"><a class="button secondary" href="/admin/edit/${encodeURIComponent(post.id)}">Bewerken</a><a class="button danger" href="/admin/delete/${encodeURIComponent(post.id)}">Verwijderen</a></div></li>`;
    })
    .join('');
  return `<section class="panel admin-stories"><a class="back-link" href="/admin">${icon('left')} Overzicht</a><h1>Alle verhalen</h1><p>${formatNumber(total)} ${total === 1 ? 'verhaal' : 'verhalen'}${q ? ` voor “${escapeHtml(q)}”` : ' in het archief'}, het laatst toegevoegde eerst. Stel hier per verhaal het aantal herkenningen in, of open een verhaal om het te bewerken of te verwijderen.</p><form class="search-form admin-search" role="search" method="get" action="/admin/verhalen"><label for="admin-story-search">Zoek op titel, auteur of thema</label><div class="search-controls"><input id="admin-story-search" name="q" value="${escapeHtml(q)}" maxlength="200"><button>${icon('search')} Zoeken</button></div></form>${q ? `<p><a class="quiet-link" href="/admin/verhalen">Alle verhalen tonen</a></p>` : ''}${rows ? `<ol class="admin-story-list">${rows}</ol>` : '<p class="empty">Geen verhalen gevonden.</p>'}${pages > 1 ? `<nav class="admin-pages" aria-label="Pagina's"><span>Pagina ${page} van ${pages}</span>${page > 1 ? `<a class="button secondary" href="${escapeHtml(pageLink(page - 1))}">${icon('left')} Vorige</a>` : ''}${page < pages ? `<a class="button secondary" href="${escapeHtml(pageLink(page + 1))}">Volgende ${icon('right')}</a>` : ''}</nav>` : ''}</section>`;
}

const numberFormat = new Intl.NumberFormat('nl-NL');
function formatNumber(value) {
  return numberFormat.format(value);
}
function adminDashboard(stats) {
  const topReadCount = stats.postReads.reduce((max, post) => Math.max(max, post.read_count), 1);
  const topReadPosts = stats.postReads.slice(0, 5);
  const readRows = topReadPosts
    .map(
      (post) =>
        `<li><div><a href="/posts/${encodeURIComponent(post.id)}">${escapeHtml(post.title)}</a></div><meter min="0" max="${topReadCount}" value="${post.read_count}"></meter><strong>${formatNumber(post.read_count)}</strong><a class="button danger" href="/admin/read-metrics/${encodeURIComponent(post.id)}/purge">Teller wissen</a></li>`,
    )
    .join('');
  return `<section class="admin-overview"><div><p class="eyebrow">Beheer</p><h1>Overzicht</h1><p>Volg in één oogopslag hoeveel verhalen zijn ingevoerd, gelezen en beantwoord.</p><a class="button secondary" href="/admin/export">${icon('download')} Archief exporteren</a><a class="button secondary" href="/admin/verhalen">${icon('list')} Alle verhalen</a><a class="button secondary" href="/admin/leesroutes">${icon('route')} Leesroutes beheren</a></div><div class="stats-grid"><article><span>${formatNumber(stats.readCount)}</span><p>Keer gelezen</p></article><article><span>${formatNumber(stats.postCount)}</span><p>Verhalen in het archief</p></article><article><span>${formatNumber(stats.replyCount)}</span><p>Reacties</p></article></div></section><div class="admin-workspace"><section class="panel metrics-panel"><div class="section-heading"><p class="eyebrow">Leesstatistieken</p><h2>Meest gelezen verhalen</h2><p>Een handig overzicht van welke vijf verhalen het vaakst zijn geopend.</p></div><ol class="read-metrics">${readRows || '<li class="empty">Nog geen verhalen om te meten.</li>'}</ol></section>${adminPostForm()}</div>`;
}
function adminReplyForm(post) {
  return `<section class="panel reply-panel"><h2>Reactie toevoegen</h2><form method="post" action="/admin/reply/${encodeURIComponent(post.id)}" class="stack"><label>Reageert op (naam)<input name="originalReplier" value="${escapeHtml(post.author)}" maxlength="200" required></label><label>Naam beheerder<input name="author" value="Beheerder" maxlength="200" required></label><label>Reactie<textarea name="body" rows="6" required placeholder="Schrijf hier je reactie…"></textarea></label><button>Reactie opslaan</button></form></section>`;
}
function postRevision(post) {
  return crypto.createHash('sha256').update(JSON.stringify(post)).digest('hex');
}
// The text an administrator typed, so a rejected or interrupted save never loses it.
function formDraft(body, kind) {
  if (kind === 'reply')
    return `Reageert op: ${body.originalReplier || ''}\nNaam beheerder: ${body.author || ''}\n\n${body.body || ''}`;
  if (kind === 'path')
    return `Titel: ${body.title || ''}\nOmschrijving: ${body.description || ''}\nVerhalen: ${[
      1, 2, 3, 4, 5,
    ]
      .map((index) => body[`post${index}`])
      .filter(Boolean)
      .join(', ')}`;
  // The "Ik herken dit" total too, when the form had one, so a rejected value is not lost.
  const recognitions =
    body.recognitions == null || body.recognitions === ''
      ? ''
      : `\nHerkenningen: ${body.recognitions}`;
  return `Titel: ${body.title || ''}\nAuteur: ${body.author || ''}\nLabels: ${body.labels || ''}${recognitions}\n\n${body.body || ''}`;
}
function unsavedPage(req, res, { status, title, heading, message, draft = '', href, linkText }) {
  return send(
    res,
    layout(
      title,
      `<section class="panel"><h1>${escapeHtml(heading)}</h1><p role="alert">${escapeHtml(message)}</p>${draft ? `<label class="stack">Jouw invoer<textarea rows="14" readonly>${escapeHtml(draft)}</textarea></label>` : ''}<p><a class="button" href="${escapeHtml(href)}">${escapeHtml(linkText)}</a></p></section>`,
      { admin: Boolean(req.admin), siteUrl: getSiteUrl(req), robots: 'noindex, nofollow' },
    ),
    status,
  );
}
function editConflict(req, res, body, postId, replyId) {
  return unsavedPage(req, res, {
    status: 409,
    title: replyId ? 'Reactie opnieuw openen' : 'Verhaal gewijzigd',
    heading: replyId
      ? 'Dit verhaal of deze reactie is intussen gewijzigd'
      : 'Dit verhaal is intussen gewijzigd',
    message:
      'Open de laatste versie voordat je verder bewerkt. Je ingevoerde tekst staat hieronder zodat je die kunt kopiëren.',
    draft: formDraft(body, replyId ? 'reply' : 'story'),
    href: replyId
      ? `/admin/reply/${encodeURIComponent(postId)}/${encodeURIComponent(replyId)}/edit`
      : `/admin/edit/${encodeURIComponent(postId)}`,
    linkText: 'Laatste versie openen',
  });
}
function deleteStoryPage(post) {
  const replies = (post.replies || []).length;
  return `<section class="panel"><h1>Verhaal verwijderen?</h1><p>Dit verwijdert “${escapeHtml(post.title)}” van ${escapeHtml(post.author)}${replies ? ` met ${replies} ${replies === 1 ? 'reactie' : 'reacties'}` : ''} uit het archief, samen met de leesteller. Leesroutes slaan het verhaal daarna over.</p><p>De vijf privéback-ups op de server bevatten het verhaal nog tot vijf latere wijzigingen; externe back-ups moet je apart opschonen.</p><form method="post" action="/admin/delete/${encodeURIComponent(post.id)}" class="form-actions"><input type="hidden" name="revision" value="${postRevision(post)}"><input type="hidden" name="confirmation" value="yes"><button class="danger">Ja, verhaal verwijderen</button><a class="button secondary" href="/posts/${encodeURIComponent(post.id)}">Annuleren</a></form></section>`;
}

module.exports = {
  loginPage,
  loginPageOptions,
  adminPostForm,
  adminDashboard,
  adminReplyForm,
  formatNumber,
  postRevision,
  formDraft,
  unsavedPage,
  editConflict,
  deleteStoryPage,
  adminStoriesPage,
};
