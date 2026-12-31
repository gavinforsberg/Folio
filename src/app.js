'use strict';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const { types, colors, covers, blank, related, find } = library;
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const icon = (name, size = 18) =>
  `<svg aria-hidden="true" class="icon i-${name}" width="${size}" height="${size}" viewBox="0 0 24 24">${icons[name]}</svg>`;
const act = (action, label, content, cls = '', id = '') =>
  `<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${content}</button>`;
const small = (action, label, name, id, cls = '') =>
  act(action, label, icon(name, 17), 'small ' + cls, id);
const typeIcon = (type) => `<span class="type-icon ${type}">${icon(types[type].icon, 18)}</span>`;
const itemById = (id) => state?.items.find((i) => i.id === id);
const collection = (id) => state.collections.find((c) => c.id === id);
const colorClass = (c) => 'color-' + Math.max(0, colors.indexOf(c?.color));
const folder = (c) => `<span class="folder ${colorClass(c)}">${icon('folder', 17)}</span>`;
const active = () => state.items.filter((i) => !i.deletedAt);
const isMac = navigator.platform.includes('Mac');
const key = isMac ? '⌘' : 'Ctrl';
const defaults = { page: 'library', id: '', sort: 'updated', filter: '', tag: '', search: '' };
let state,
  appVersion,
  route = { ...defaults },
  historyStack = [],
  editor = null,
  saving = false,
  toastTimer;
let layout = localStorage.getItem('layout') === 'grid' ? 'grid' : 'list';
let recent = readRecent();
const api = window.folio;
const main = $('#main'),
  dialog = $('#dialog'),
  menu = $('#menu');

function readRecent() {
  try {
    const result = JSON.parse(localStorage.getItem('recent') || '[]');
    if (Array.isArray(result)) return result;
  } catch {
    /* Ignore a damaged view preference. */
  }
  return [];
}
function remember(ids) {
  recent = [...new Set(ids)].slice(0, 40);
  localStorage.setItem('recent', JSON.stringify(recent));
}
function age(time) {
  const mins = Math.floor((Date.now() - Date.parse(time)) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return mins + ' min ago';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return days + ' days ago';
  return new Date(time).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
function toast(text, error = false) {
  clearTimeout(toastTimer);
  const box = $('#toast');
  box.innerHTML = icon(error ? 'circle-alert' : 'circle-check') + esc(text);
  box.hidden = false;
  toastTimer = setTimeout(() => (box.hidden = true), error ? 6500 : 2600);
}
function fail(e) {
  console.error(e);
  toast(e.message || 'Something went wrong. Try again.', true);
}

// Commit to disk before changing the current view. A failed save keeps the form intact.
async function change(mutate, after, secretUpdate = undefined) {
  if (saving) return;
  saving = true;
  main.inert = true;
  const copy = structuredClone(state);
  try {
    mutate(copy);
    await api.save(copy, secretUpdate);
    state = copy;
    after();
  } catch (e) {
    if (!editor && route.page === 'doc') render(main.scrollTop);
    fail(e);
  } finally {
    saving = false;
    main.inert = false;
  }
}

function sidebar() {
  const selected = editor ? '' : route.page;
  function nav(id, name, symbol) {
    return act('nav', name, icon(symbol, 19) + name, 'nav ' + (selected === id ? 'active' : ''), id);
  }
  $('#side').innerHTML = `
    <div class="brand"><img src="assets/folio.svg" alt="">Folio
      ${small('collapse', 'Collapse sidebar', 'panel-left')}
    </div>
    ${act('search', 'Search', icon('search', 17) + 'Search' + `<kbd>${key} K</kbd>`, 'search-btn')}
    <nav>
    ${nav('library', 'Library', 'library-big')}
    ${nav('all', 'All documents', 'files')}
    ${nav('favorites', 'Favorites', 'star')}
    ${nav('recent', 'Recent', 'clock-3')}
    ${nav('credentials', 'Credentials', 'key-round')}
    <div class="divider"></div>
    <div class="nav-heading">Folders ${small('add-folder', 'New folder', 'plus')}</div>
    ${state.collections
      .map(
        (
          c
        ) => `<div class="folder-row ${selected === 'collection' && c.id === route.id ? 'active' : ''}">
      ${act('folder', c.name, folder(c) + `<span class="clip">${esc(c.name)}</span>`, 'nav', c.id)}
      ${small('folder-menu', 'Manage ' + c.name, 'ellipsis', c.id)}
      </div>`
      )
      .join('')}
    ${act('folder', 'Unfiled', icon('folder', 17) + 'Unfiled', 'nav ' + (selected === 'collection' && !route.id ? 'active' : ''), '')}
    </nav>
    <div class="bottom">
    ${nav('trash', 'Trash', 'trash-2')}
    ${act('settings', 'Settings', icon('settings', 19) + 'Settings', 'nav')}
    <div class="device">${icon('shield-check', 17)} Encrypted ${act('lock', 'Lock Folio', icon('lock-keyhole', 14) + 'Lock', 'secondary')}</div>
    </div>`;
}

function navigate(page = 'library', id = '', extra = {}) {
  if (editor && dirty()) return confirmDiscard(() => navigate(page, id, extra));
  if (page === 'doc') {
    historyStack.push({ ...route, scroll: main.scrollTop });
    if (historyStack.length > 30) historyStack.shift();
    if (!itemById(id)?.deletedAt) remember([id, ...recent]);
  } else historyStack = [];
  route = { ...defaults, page, id, ...extra };
  editor = null;
  render();
}
function back() {
  if (editor && dirty()) return confirmDiscard(() => render(route.scroll || 0));
  if (editor) editor = null;
  else route = historyStack.pop() || { ...defaults };
  render(route.scroll || 0);
}
function render(scroll = 0) {
  hideCredential();
  menu.hidden = true;
  if (dialog.open) dialog.close();
  if (
    (route.page === 'doc' && !itemById(route.id)) ||
    (route.page === 'collection' && route.id && !collection(route.id))
  )
    route = { ...defaults };
  sidebar();
  $('#bar').innerHTML = small('collapse', 'Show sidebar', 'panel-left');
  if (editor) editView();
  else if (route.page === 'doc') detail(itemById(route.id));
  else dashboard();
  main.scrollTop = scroll;
}
function favoriteButton(item, cls = '') {
  return small(
    'star',
    item.favorite ? 'Remove from favorites' : 'Add to favorites',
    'star',
    item.id,
    cls + (item.favorite ? ' gold' : '')
  );
}
function card(i, favorite = false) {
  const c = collection(i.collectionId);
  const caption = (c ? esc(c.name) + ' <b>·</b> ' : '') + age(i.deletedAt || i.updatedAt);
  return `<div class="card ${favorite ? 'favorite-card' : ''}">
    ${act(
      'open',
      i.title,
      `<div class="cover ${i.cover || 'alpine'}"></div><div class="card-base">
       ${typeIcon(i.type)}<div class="clip"><strong class="clip">${esc(i.title)}</strong>
       <div class="sub clip">${attachmentBadge(i)}${caption}</div></div></div>`,
      'card-link',
      i.id
    )}
    ${i.deletedAt ? '' : favoriteButton(i, 'on-cover')}
    </div>`;
}
function row(i) {
  const c = collection(i.collectionId);
  const date = i.deletedAt || i.updatedAt;
  return `<div class="doc-row" data-open="${i.id}">
    ${act('open', i.title, typeIcon(i.type) + `<span class="clip">${esc(i.title)}</span>` + attachmentBadge(i), 'doc-title', i.id)}
    <span class="doc-folder">${c ? folder(c) : ''}<span class="clip">${esc(c?.name || 'Unfiled')}</span></span>
    <span class="kind ${i.type}">${types[i.type].name}</span>
    <span class="time" title="${esc(new Date(date).toLocaleString())}">${age(date)}</span>
    ${small('item-menu', 'Options for ' + i.title, 'ellipsis', i.id)}
  </div>`;
}
function visibleItems() {
  let items = active();
  switch (route.page) {
    case 'credentials':
      items = items.filter((i) => i.type === 'credential');
      break;
    case 'favorites':
      items = items.filter((i) => i.favorite);
      break;
    case 'trash':
      items = state.items.filter((i) => i.deletedAt);
      break;
    case 'collection':
      items = items.filter((i) => (i.collectionId || '') === route.id);
      break;
    case 'recent':
      items = recent.map(itemById).filter((i) => i && !i.deletedAt);
      break;
    case 'search':
      items = find(state, route.search);
      break;
  }
  if (route.filter) items = items.filter((i) => i.type === route.filter);
  if (route.tag) items = items.filter((i) => i.tags.includes(route.tag));
  if (route.sort === 'title') items.sort((a, b) => a.title.localeCompare(b.title));
  else if (route.sort === 'oldest') items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  else if (route.sort === 'updated')
    items.sort((a, b) => (b.deletedAt || b.updatedAt).localeCompare(a.deletedAt || a.updatedAt));
  return items;
}
const sections = ['asset', 'article', 'credential', 'checklist'];

function directory() {
  const groups = library.folderSummary(state);
  return `<section class="directory">
    <div class="section-title"><h2>Folders</h2><span class="count">${state.collections.length}</span>
    <div class="spacer"></div>
    ${act('add-folder', 'New folder', icon('folder-plus', 16) + 'New folder', 'secondary')}</div>
    <div class="table">
      <div class="folder-line table-head"><span>Folder</span>${sections.map((type) => `<span>${types[type].name}s</span>`).join('')}<span>Total</span></div>
      ${groups
        .map((group) => {
          const f = group.folder;
          return `<div class="folder-line">
          ${act('folder', f.name, folder(f) + `<span class="clip">${esc(f.name)}</span>`, 'folder-title', f.id)}
          ${sections
            .map((type) =>
              act(
                'folder-' + type,
                f.name + ' · ' + types[type].name + 's (' + group[type] + ')',
                `<span class="${group[type] ? 'kind ' + type : 'sub'}">${group[type]}</span>`,
                'folder-stat',
                f.id
              )
            )
            .join('')}
          ${act('folder', 'Open ' + f.name, group.total + icon('chevron-right', 15), 'folder-total', f.id)}
        </div>`;
        })
        .join('')}
    </div></section>`;
}

function folderTabs() {
  const group = library.folderSummary(state).find((g) => g.folder.id === route.id);
  return `<div class="folder-tabs">${['', ...sections]
    .map((type) => {
      const label = type ? types[type].name + 's' : 'All';
      return act(
        'type-filter',
        label,
        label + `<span>${group[type || 'total']}</span>`,
        type === route.filter ? 'current' : '',
        type
      );
    })
    .join('')}</div>`;
}

function dashboard() {
  const page = route.page,
    home = page === 'library';
  const titles = {
    library: 'Library',
    favorites: 'Favorites',
    recent: 'Recent',
    credentials: 'Credentials',
    trash: 'Trash',
    collection: collection(route.id)?.name || 'Unfiled',
    all: 'All documents',
    search: 'Search results',
  };
  const items = visibleItems();
  const favs = home ? active().filter((i) => i.favorite) : [];
  const inFolder = page === 'collection';
  const newType = inFolder ? route.filter : '';
  const label = newType ? 'New ' + types[newType].name.toLowerCase() : 'New document';
  const create =
    page === 'credentials'
      ? act('new', 'New credential', icon('plus', 18) + 'New credential', 'primary', 'credential')
      : `<div class="split">
    ${act('new', label, icon('plus', 18) + label, 'primary', newType)}
    ${act('new-menu', 'Choose document type', icon('chevron-down', 16), 'primary')}
    </div>`;
  const filtered = route.filter || route.tag;
  const empty =
    {
      trash: 'Trash is empty',
      favorites: 'Star a document to see it here',
      credentials: 'Save a login here or add one from an asset',
      recent: 'Documents you open will appear here',
      search: 'No matching documents',
    }[page] || 'No documents yet';
  main.innerHTML = `<div class="page">
    ${inFolder ? act('nav', 'Back to Library', icon('arrow-left', 15) + 'Library', 'subtle folder-back', 'library') : ''}
    <div class="heading"><h1 class="clip">${esc(titles[page])}</h1>
    ${inFolder && route.id ? small('folder-menu', 'Manage folder', 'ellipsis', route.id) : ''}
    <div class="spacer"></div>
    ${page === 'trash' ? (items.length ? act('empty-trash', 'Empty trash', 'Empty trash', 'secondary danger') : '') : create}</div>
    ${
      favs.length
        ? `<section class="favorites">
      <div class="section-title"><h2>Favorites</h2><span class="spacer"></span>
      ${act('nav', 'View all favorites', 'View all ' + icon('chevron-right', 15), 'subtle', 'favorites')}</div>
      <div class="cards">${favs
        .slice(0, 3)
        .map((i) => card(i, true))
        .join('')}</div></section>`
        : ''
    }
    ${
      home
        ? directory()
        : `${inFolder ? folderTabs() : ''}<section>
    <div class="section-title controls"><h2 class="clip">${page === 'search' ? '“' + esc(route.search) + '”' : page === 'recent' ? 'Recently opened' : page === 'credentials' ? 'Saved logins' : newType ? types[newType].name + 's' : 'Documents'}</h2>
    <span class="count">${items.length}</span><div class="spacer"></div>
    ${page === 'credentials' ? '' : act('filter', 'Filter', icon('list-filter', 16) + 'Filter', 'secondary ' + (filtered ? 'selected' : ''))}
    ${act('sort', 'Sort', icon('arrow-up-down', 15) + 'Sort', 'secondary')}
    <div class="segmented">${['list', 'grid']
      .map((view) =>
        act(
          'layout',
          view === 'list' ? 'List view' : 'Grid view',
          icon(view === 'list' ? 'list' : 'layout-grid', 16),
          view === layout ? 'chosen' : '',
          view
        )
      )
      .join('')}</div>
    </div>
    ${
      filtered
        ? `<div class="tags">${route.filter ? act('type-filter', 'Clear type', types[route.filter].name + icon('x', 14), 'chip') : ''}
      ${route.tag ? act('clear-tag', 'Clear tag', '#' + esc(route.tag) + icon('x', 14), 'chip') : ''}</div>`
        : ''
    }
    ${
      !items.length
        ? `<div class="empty">${icon(page === 'credentials' ? 'key-round' : 'files', 32)}<h3>${filtered ? 'No matching documents' : empty}</h3>
      ${filtered ? act('clear-filter', 'Clear filters', 'Clear filters', 'secondary') : ''}</div>`
        : layout === 'list'
          ? `<div class="table"><div class="doc-row table-head"><span>Name</span><span>Folder</span><span>Type</span><span>${page === 'trash' ? 'Deleted' : 'Updated'}</span></div>
      ${items.map(row).join('')}</div>`
          : `<div class="cards">${items.map((i) => card(i)).join('')}</div>`
    }
    </section>`
    }</div>`;
}

// A reveal is tied to the current view. A late IPC response must never make a
// password visible again after a lock, focus change, or navigation.
let revealTimer;
let revealEpoch = 0;
function hideCredential() {
  revealEpoch++;
  clearTimeout(revealTimer);
  const field = $('#secret-value') || $('.credential-form #password');
  if (!field) return;
  if (field.readOnly) field.value = '';
  field.type = 'password';
  const toggle = main.querySelector('[data-action="reveal"]');
  if (toggle) {
    toggle.innerHTML = icon('eye', 17);
    toggle.setAttribute('aria-label', 'Show password for 15 seconds');
    toggle.title = 'Show password for 15 seconds';
  }
}
window.addEventListener('blur', hideCredential);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hideCredential();
});
main.addEventListener('focusout', (event) => {
  const row = event.target.closest('.secret-row');
  if (row && !row.contains(event.relatedTarget)) hideCredential();
});

async function toggleCredential(button) {
  const field = $('#secret-value') || $('.credential-form #password');
  if (!field) return;
  if (field.type === 'text') return hideCredential();
  const epoch = ++revealEpoch;
  if (field.readOnly) {
    const password = await api.reveal(button.dataset.id);
    if (epoch !== revealEpoch || !field.isConnected) return;
    field.value = password;
  } else if (!field.value) {
    field.focus();
    return toast('Enter or generate a password first.');
  }
  field.type = 'text';
  button.innerHTML = icon('eye-off', 17);
  button.setAttribute('aria-label', 'Hide password');
  button.title = 'Hide password';
  revealTimer = setTimeout(hideCredential, 15000);
}

function credentialDetail(i) {
  if (i.deletedAt) return '<p class="sub">Restore this credential to access the login.</p>';
  const link = i.url && library.validCredentialUrl(i.url);
  return `<dl class="facts login-details">
    ${
      i.username
        ? `<div><dt>Username</dt><dd><span>${esc(i.username)}</span>
      ${small('copy-username', 'Copy username', 'copy', i.id)}</dd></div>`
        : ''
    }
    <div><dt>Password</dt><dd class="secret-row">
      <input type="password" readonly id="secret-value" aria-label="Password" autocomplete="off" placeholder="••••••••••••">
      ${small('reveal', 'Show password for 15 seconds', 'eye', i.id)}
      ${small('copy-password', 'Copy password', 'copy', i.id)}
    </dd></div>
    ${link ? `<div><dt>Website</dt><dd><a href="${esc(i.url)}">${esc(i.url)} ${icon('external-link', 14)}</a></dd></div>` : ''}
  </dl>`;
}

function assetCredentials(i, credentials) {
  if (i.deletedAt) return '';
  const existing = active().some((other) => other.type === 'credential' && !credentials.includes(other));
  return `<section class="related linked-credentials">
    <div class="actions"><h2>Credentials</h2><span class="count">${credentials.length}</span>
    <div class="spacer"></div>
    ${existing ? act('link-credential', 'Link existing credential', icon('link', 15) + 'Link existing', 'subtle', i.id) : ''}
    ${act('add-credential', 'Add credential', icon('plus', 15) + 'Add credential', 'secondary', i.id)}</div>
    ${credentials.length ? credentials.map(row).join('') : '<p class="sub">Link a login to this asset to find it here.</p>'}
  </section>`;
}

function detail(i) {
  const c = collection(i.collectionId);
  const allLinks = related(state, i);
  const links = i.type === 'asset' ? allLinks.filter((other) => other.type !== 'credential') : allLinks;
  const done = i.steps.filter((s) => s.done).length;
  main.innerHTML = `<div class="page reading">
    <div class="actions">${act('back', 'Back', icon('arrow-left', 17) + 'Back', 'subtle')}
    <div class="spacer"></div>
    ${
      i.deletedAt
        ? act('restore', 'Restore', 'Restore', 'primary', i.id)
        : favoriteButton(i) +
          attachButton() +
          act('edit', 'Edit', icon('pencil', 15) + 'Edit', 'secondary', i.id)
    }
    ${small('item-menu', 'Document options', 'ellipsis', i.id)}</div>
    <div class="article-top">
      <div class="byline">${typeIcon(i.type)}${types[i.type].name} <span> / </span>
      ${c ? act('folder', c.name, folder(c) + esc(c.name), 'subtle', c.id) : 'Unfiled'}</div>
      <h1>${esc(i.title)}</h1>
      <div class="sub">${i.deletedAt ? 'In trash' : 'Updated ' + age(i.updatedAt)}
      ${i.id.startsWith('sample-') ? ' · Example document' : ''}</div>
      ${i.tags.length ? `<div class="tags">${i.tags.map((tag) => act('tag', tag, '#' + esc(tag), 'chip', tag)).join('')}</div>` : ''}
    </div>
    ${i.type === 'asset' && i.fields.length ? `<dl class="facts">${i.fields.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>` : ''}
    ${i.type === 'credential' ? credentialDetail(i) : ''}
    <article class="prose">${markdown(i.body)}</article>
    ${
      i.type === 'checklist'
        ? `<section class="tasks"><div class="actions"><strong>${done} of ${i.steps.length} complete</strong>
      <div class="spacer"></div>${!i.deletedAt && done ? act('reset', 'Reset checklist', icon('rotate-ccw', 15) + 'Reset', 'subtle', i.id) : ''}</div>
      <progress max="${i.steps.length || 1}" value="${done}"></progress>
      ${i.steps.map((step, n) => `<label><input type="checkbox" data-step="${n}" ${step.done ? 'checked' : ''} ${i.deletedAt ? 'disabled' : ''}><span>${esc(step.text)}</span></label>`).join('')}
    </section>`
        : ''
    }
    ${attachmentSection(i)}
    ${
      i.type === 'asset'
        ? assetCredentials(
            i,
            allLinks.filter((other) => other.type === 'credential')
          )
        : ''
    }
    ${links.length ? `<section class="related"><h2>${i.type === 'credential' && links.every((other) => other.type === 'asset') ? 'Linked assets' : 'Related documents'}</h2>${links.map(row).join('')}</section>` : ''}
    </div>`;
}

function begin(type, original = null, duplicate = false, linkedAsset = null) {
  if (type === 'credential' && duplicate) return;
  if (editor && dirty()) return confirmDiscard(() => begin(type, original, duplicate, linkedAsset));
  const item = original
    ? structuredClone(original)
    : blank(type, route.page === 'collection' ? route.id : '');
  if (duplicate) {
    item.id = crypto.randomUUID();
    item.title += ' (copy)';
    item.createdAt = new Date().toISOString();
    item.favorite = false;
  }
  if (original) item.links = related(state, original).map((i) => i.id);
  if (linkedAsset) {
    item.links = [linkedAsset.id];
    item.collectionId = linkedAsset.collectionId;
  }
  editor = { item, existing: !!original && !duplicate, changed: false };
  render();
  $('#title').focus();
}
function dirty() {
  return editor?.changed;
}
function entryHTML(type, entry = {}) {
  const task = type === 'checklist';
  return `<div class="entry">
    ${
      task
        ? `<input type="checkbox" aria-label="Step complete" ${entry.done ? 'checked' : ''}>
      <input class="step" placeholder="Describe the step" aria-label="Step" value="${esc(entry.text)}">`
        : `<input class="field-label" placeholder="Field name" aria-label="Field name" value="${esc(entry.label)}">
      <input class="field-value" placeholder="Value" aria-label="Field value" value="${esc(entry.value)}">`
    }
    ${small('up', 'Move up', 'arrow-up')}${small('down', 'Move down', 'arrow-down')}${small('remove-entry', 'Remove', 'x')}
    </div>`;
}
function credentialEditor(i, existing) {
  return `<section class="credential-form">
    <div class="metadata">
      <label>Username<input id="username" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Username or email" value="${esc(i.username)}"></label>
      <label>Website <span class="sub">(optional)</span><input type="url" id="url" autocomplete="off" spellcheck="false" placeholder="https://example.com" value="${esc(i.url)}"></label>
    </div>
    <label for="password">${existing ? 'New password' : 'Password'}</label>
    <div class="secret-row">
      <input type="password" id="password" autocapitalize="none" autocomplete="new-password" spellcheck="false"
        placeholder="${existing ? 'Leave blank to keep the current password' : 'Enter a password or generate one'}">
      ${small('reveal', 'Show password for 15 seconds', 'eye', i.id)}
      ${act('generate', 'Generate password', icon('dices', 16) + 'Generate', 'secondary')}
    </div>
    <p class="sub">Only the password field is hidden from search. Keep secrets out of notes and tags.</p>
  </section>`;
}

function assetInputs(fields) {
  return `<div class="metadata device-fields">${fields
    .map(
      ({ id, label, value, hint }) =>
        `<label>${esc(label)}<input id="asset-${id}" data-label="${esc(label)}" placeholder="${esc(hint)}" autocomplete="off" spellcheck="false" ${id === 'device' ? 'list="device-options"' : ''} value="${esc(value)}"></label>`
    )
    .join('')}</div>
  <datalist id="device-options">${library.deviceTypes.map((type) => `<option value="${type}"></option>`).join('')}</datalist>`;
}

function editView() {
  const { item: i, existing } = editor;
  const asset = i.type === 'asset' ? library.assetForm(i.fields) : null;
  const entries = asset ? asset.custom : i.steps;
  const links = active().filter((other) => other.id !== i.id);
  const preferred = i.type === 'credential' ? 'asset' : i.type === 'asset' ? 'credential' : '';
  if (preferred) links.sort((a, b) => Number(b.type === preferred) - Number(a.type === preferred));
  const saveLabel = i.type === 'credential' ? 'Save credential' : 'Save document';
  main.innerHTML = `<div class="page reading edit">
    <div class="actions">
    ${act('back', 'Cancel', icon('arrow-left', 16) + 'Cancel', 'subtle')}
    <div class="spacer"></div>
    ${act('save', saveLabel, icon('check', 16) + saveLabel, 'primary')}</div>
    <div class="byline">${typeIcon(i.type)} ${existing ? 'Edit' : 'New'} ${types[i.type].name.toLowerCase()}</div>
    <input id="title" aria-label="Title" placeholder="${i.type === 'credential' ? 'Credential name' : 'Untitled document'}" autocomplete="off" value="${esc(i.title)}">
    <div class="metadata"><label>Folder<select id="collection">
      <option value="">Unfiled</option>
      ${state.collections.map((c) => `<option value="${c.id}" ${c.id === i.collectionId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
    </select></label><label>Tags<input id="tags" placeholder="Separate with commas" value="${esc(i.tags.join(', '))}"></label></div>
    ${
      i.type === 'credential'
        ? credentialEditor(i, existing)
        : i.type !== 'article'
          ? `<section class="entries"><h3>${i.type === 'asset' ? 'Asset details' : 'Checklist steps'}</h3>
      ${asset ? assetInputs(asset.standard) : ''}
      <div id="entries">${(asset || entries.length ? entries : [{}]).map((entry) => entryHTML(i.type, entry)).join('')}</div>
      ${act('append', 'Add ' + (i.type === 'asset' ? 'field' : 'step'), icon('plus', 16) + 'Add ' + (i.type === 'asset' ? 'field' : 'step'), 'subtle')}</section>`
          : ''
    }
    <div class="writer"><div class="toolbar">
      ${[
        ['heading-2', 'Heading', 'heading'],
        ['bold', 'Bold', 'bold'],
        ['italic', 'Italic', 'italic'],
        ['code', 'Inline code', 'code'],
        ['list', 'Bullet list', 'bullet'],
        ['list-ordered', 'Numbered list', 'number'],
        ['quote', 'Quote', 'quote'],
        ['link', 'Web link', 'link'],
      ]
        .map(([image, label, action]) => small('format', label, image, action))
        .join('')}
      <div class="spacer"></div>${act('preview', 'Preview', icon('eye', 15) + 'Preview', 'subtle')}
    </div>
    <textarea id="body" aria-label="Document body" placeholder="${i.type === 'article' ? 'Start writing… Markdown is supported.' : 'Additional notes…'}" rows="${i.type === 'article' ? 11 : 5}">${esc(i.body)}</textarea>
    <article id="preview" class="prose" hidden></article></div>
    ${attachmentSection(i, true)}
    <details class="link-editor" ${i.links.length || i.type === 'credential' ? 'open' : ''}>
      <summary>${i.type === 'credential' ? 'Linked assets & documents' : i.type === 'asset' ? 'Credentials & related documents' : 'Related documents'} <span class="count" id="related-count">${i.links.length}</span></summary>
      ${
        links.length
          ? `<input id="link-search" placeholder="Find by title or type" aria-label="Find a related document">
        <div class="link-options">${links.map((other) => `<label><input type="checkbox" value="${other.id}" ${i.links.includes(other.id) ? 'checked' : ''}>${typeIcon(other.type)}${esc(other.title)}<span class="sub">${types[other.type].name}</span></label>`).join('')}</div>`
          : '<p>Create another document to add a link.</p>'
      }
    </details>
    <h3>Card cover</h3><div class="covers">${covers.map((cover) => `<label><input type="radio" value="${cover}" name="cover" aria-label="${cover}" ${(i.cover || 'alpine') === cover ? 'checked' : ''}><span class="cover ${cover}"></span></label>`).join('')}</div>
    </div>`;
}
function saveEditor() {
  if (!editor) return;
  const i = structuredClone(editor.item);
  i.title = $('#title').value.trim();
  if (!i.title) {
    $('#title').focus();
    toast('Give your document a title.', true);
    return;
  }
  i.collectionId = $('#collection').value;
  i.tags = [
    ...new Set(
      $('#tags')
        .value.split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    ),
  ];
  i.body = $('#body').value;
  i.cover = $('input[name="cover"]:checked').value;
  i.links = $$('.link-options input:checked').map((node) => node.value);
  let secretUpdate;
  if (i.type === 'credential') {
    hideCredential();
    i.username = $('#username').value;
    i.url = $('#url').value.trim();
    if (!library.validCredentialUrl(i.url)) {
      $('#url').focus();
      return toast('Use an HTTP or HTTPS address without an embedded login.', true);
    }
    const password = $('#password').value;
    if (!editor.existing && !password) {
      $('#password').focus();
      return toast('Enter or generate a password.', true);
    }
    if (password) secretUpdate = { id: i.id, password };
  }
  if (i.type === 'asset') {
    const standard = $$('.device-fields input')
      .map((el) => ({ label: el.dataset.label, value: el.value.trim() }))
      .filter((f) => f.value);
    const custom = $$('.entry')
      .map((el) => ({
        label: el.querySelector('.field-label').value.trim(),
        value: el.querySelector('.field-value').value.trim(),
      }))
      .filter((f) => f.label || f.value);
    i.fields = [...standard, ...custom];
    if (i.fields.some((f) => !f.label)) return toast('Name each field with a value.', true);
  }
  if (i.type === 'checklist') {
    i.steps = $$('.entry')
      .map((el) => ({
        text: el.querySelector('.step').value.trim(),
        done: el.querySelector('input').checked,
      }))
      .filter((s) => s.text);
    if (!i.steps.length) return toast('Add at least one step.', true);
  }
  i.updatedAt = new Date().toISOString();
  const old = i.id;
  change(
    (s) => {
      if (editor.existing) {
        const original = itemById(i.id);
        // Keep references to trashed items so restoring them reconnects their documents.
        i.links.push(...original.links.filter((id) => itemById(id)?.deletedAt));
        for (const other of s.items) {
          if (!other.deletedAt && !i.links.includes(other.id))
            other.links = other.links.filter((id) => id !== i.id);
        }
        s.items[s.items.findIndex((item) => item.id === old)] = i;
        library.keepExample(s, i);
      } else s.items.unshift(i);
    },
    () => {
      const editing = editor.existing && route.page === 'doc' && route.id === old;
      editor = null;
      if (editing) {
        route.id = i.id;
        remember([i.id, ...recent.filter((id) => id !== old)]);
        render();
      } else navigate('doc', i.id);
      toast(i.type === 'credential' ? 'Credential saved' : 'Document saved');
    },
    secretUpdate
  );
}
function format(kind) {
  const input = $('#body');
  if (input.hidden) togglePreview();
  const [a, b] = [input.selectionStart, input.selectionEnd];
  const selection = input.value.slice(a, b);
  const [prefix, suffix] = {
    bold: ['**', '**'],
    italic: ['*', '*'],
    heading: ['## ', ''],
    code: ['`', '`'],
    link: ['[', '](https://)'],
    bullet: ['- ', ''],
    number: ['1. ', ''],
    quote: ['> ', ''],
  }[kind];
  const value = selection || (kind === 'link' ? 'Link text' : 'Text');
  input.setRangeText(prefix + value + suffix, a, b, 'end');
  input.setSelectionRange(a + prefix.length, a + prefix.length + value.length);
  input.focus();
  editor.changed = true;
}
function togglePreview() {
  const input = $('#body'),
    view = $('#preview'),
    button = $('[data-action=preview]');
  view.hidden = !view.hidden;
  input.hidden = !view.hidden;
  view.innerHTML = markdown(input.value) || 'Nothing to preview yet.';
  button.innerHTML = view.hidden ? icon('eye', 15) + 'Preview' : icon('pencil', 15) + 'Write';
  button.setAttribute('aria-label', view.hidden ? 'Preview' : 'Write');
}

function popup(anchor, html) {
  menu.innerHTML = html;
  menu.hidden = false;
  const box = anchor.getBoundingClientRect();
  const left = anchor.closest('#side') ? box.left + 8 : box.right - menu.offsetWidth;
  const above = box.bottom + menu.offsetHeight > innerHeight - 15 && box.top > menu.offsetHeight;
  menu.style.left = Math.max(10, Math.min(left, innerWidth - menu.offsetWidth - 10)) + 'px';
  menu.style.top =
    Math.max(
      8,
      Math.min(
        above ? box.top - menu.offsetHeight - 5 : box.bottom + 5,
        innerHeight - menu.offsetHeight - 8
      )
    ) + 'px';
  menu.querySelector('button')?.focus({ preventScroll: true });
}
function option(action, label, image, id = '', checked = false, cls = '') {
  return act(
    action,
    label,
    icon(image, 16) + `<span class="clip">${esc(label)}</span>` + (checked ? icon('check', 16) : ''),
    cls,
    id
  );
}
function itemMenu(anchor, i) {
  popup(
    anchor,
    i.deletedAt
      ? option('restore', 'Restore', 'rotate-ccw', i.id) +
          option('purge', 'Delete forever', 'trash-2', i.id, false, 'danger')
      : option('edit', 'Edit', 'pencil', i.id) +
          option('star', i.favorite ? 'Remove from favorites' : 'Add to favorites', 'star', i.id) +
          (i.type === 'credential' ? '' : option('duplicate', 'Duplicate', 'copy', i.id)) +
          option('move', 'Move to folder', 'folder-input', i.id) +
          '<hr>' +
          option('trash', 'Move to trash', 'trash-2', i.id, false, 'danger')
  );
}
function modal(title, html, cls = '') {
  hideCredential();
  dialog.className = cls;
  dialog.innerHTML =
    `<div class="actions dialog-head"><h2>${esc(title)}</h2><div class="spacer"></div>${small('close', 'Close', 'x')}</div>` +
    html;
  if (!dialog.open) dialog.showModal();
}
function confirmAction(title, detail, label, callback) {
  modal(
    title,
    `<p>${esc(detail)}</p><div class="actions end">
    ${act('close', 'Cancel', 'Cancel', 'secondary')}${act('confirm', label, esc(label), 'primary destructive')}</div>`
  );
  $('#dialog [data-action=confirm]').onclick = () => {
    dialog.close();
    callback();
  };
}
function confirmDiscard(next) {
  confirmAction('Discard changes?', 'Your unsaved edits will be lost.', 'Discard', () => {
    api.discardAttachments().catch(fail);
    editor = null;
    next();
  });
}
function folderForm(c) {
  modal(
    c ? 'Edit folder' : 'New folder',
    `<form id="folder-form">
    <label>Name<input required id="folder-name" placeholder="Folder name" value="${esc(c?.name)}" autocomplete="off"></label>
    <div class="swatches">${colors.map((col, n) => `<label class="color-${n}"><input type="radio" name="color" aria-label="${['Blue', 'Purple', 'Green', 'Orange', 'Pink', 'Gray', 'Teal'][n]}" value="${col}" ${col === (colors.includes(c?.color) ? c.color : colors[0]) ? 'checked' : ''}><span>${icon('check', 16)}</span></label>`).join('')}</div>
    <div class="actions end">${act('close', 'Cancel', 'Cancel', 'secondary')}<button class="primary">${c ? 'Save changes' : 'Create folder'}</button></div></form>`
  );
  $('#folder-name').select();
  $('#folder-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#folder-name').value.trim();
    const input = $('#folder-name');
    input.setCustomValidity(
      !name
        ? 'Enter a name.'
        : state.collections.some((o) => o.id !== c?.id && o.name.toLowerCase() === name.toLowerCase())
          ? 'That name is already in use.'
          : ''
    );
    input.oninput = () => input.setCustomValidity('');
    if (!input.reportValidity()) return;
    const updated = {
      name,
      color: $('[name=color]:checked').value,
      id: c?.id || crypto.randomUUID(),
      icon: 'folder',
    };
    change(
      (s) => {
        if (c) s.collections[s.collections.findIndex((o) => o.id === c.id)] = updated;
        else s.collections.push(updated);
      },
      () => (c ? render(main.scrollTop) : navigate('collection', updated.id))
    );
  };
}

function settings() {
  const examples = state.items.filter(
    (i) => i.type !== 'credential' && i.id.startsWith('sample-')
  ).length;
  modal(
    'Settings',
    `${appearance()}${securitySettings()}
    <div class="update-setting">
      <div><h3>Folio ${esc(appVersion)}</h3><p>Check GitHub and automatically install the latest stable release. Folio restarts after updating.</p></div>
      ${act('check-updates', 'Check for Updates', icon('download', 16) + 'Check for Updates', 'secondary')}
    </div>
    <h3>Library & backups</h3>
    <p>Folio keeps up to seven daily backups and seven copies from before imports. Backups include attachments and may contain deleted records.</p>
    <p>Attachments use ${fileSize(attachmentBytes())} of 100 MiB, including trash.</p>
    <div class="settings-actions">
    ${option('export', 'Export backup', 'download')}
    ${option('import', 'Import backup', 'upload')}
    ${option('show-folder', 'Show data folder', 'folder-open')}
    </div>
    ${
      examples
        ? `<h3>Example documents</h3><p>Keep your own documents, including any examples you edited. Remove the remaining ${examples} example${examples === 1 ? '' : 's'} from this library.</p>
      ${act('remove-examples', 'Remove examples', 'Remove examples', 'secondary')}`
        : ''
    }
    <div class="about">${key} K to search <span>·</span> ${key} N to create</div>`,
    'settings'
  );
}
function search() {
  modal(
    'Search library',
    `<div class="search-field">${icon('search')}<input type="search" id="query" placeholder="Search documents, filenames, tags and more" aria-label="Search library"></div>
    <div id="matches"></div>`,
    'search-modal'
  );
  $('#query').focus();
  const update = () => {
    const query = $('#query').value.trim();
    const results = find(state, query);
    $('#matches').innerHTML =
      `<p>${query ? results.length + ' results' : 'Recently updated'}</p>` +
      results
        .slice(0, 7)
        .map((i) =>
          act(
            'open',
            i.title,
            typeIcon(i.type) +
              `<span class="clip">${esc(i.title)}</span>
        <span class="sub clip">${esc(collection(i.collectionId)?.name || types[i.type].name)}</span>`,
            'match',
            i.id
          )
        )
        .join('') +
      (query && results.length
        ? act('results', 'Show all results', 'Show all results' + icon('chevron-right', 15), 'subtle')
        : '');
  };
  $('#query').oninput = update;
  $('#query').onkeydown = (e) => {
    if (e.key === 'Enter') $('#matches .match')?.click();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      $('#matches .match')?.focus();
    }
  };
  update();
}

function modify(id, update, message = '', keep = false) {
  const scroll = main.scrollTop;
  let target;
  return change(
    (s) => {
      target = s.items.find((i) => i.id === id);
      update(target);
      if (keep) {
        target.updatedAt = new Date().toISOString();
        library.keepExample(s, target);
      }
    },
    () => {
      if (id !== target.id) {
        if (route.page === 'doc' && route.id === id) route.id = target.id;
        historyStack.forEach((r) => {
          if (r.page === 'doc' && r.id === id) r.id = target.id;
        });
        remember(recent.map((o) => (o === id ? target.id : o)));
      }
      render(scroll);
      if (message) toast(message);
    }
  );
}
function markDeleted(id, restore) {
  change(
    (s) => {
      s.items.find((i) => i.id === id).deletedAt = restore ? null : new Date().toISOString();
    },
    () => {
      if (route.page === 'doc' && route.id === id) back();
      else render(main.scrollTop);
      toast(restore ? 'Document restored' : 'Moved to trash');
    }
  );
}
function purge(ids) {
  confirmAction(
    'Delete permanently?',
    `This will permanently delete ${ids.size === 1 ? 'one document' : ids.size + ' documents'} and remove references to them. This cannot be undone.`,
    'Delete forever',
    () =>
      change(
        (s) => library.remove(s, ids),
        () => {
          remember(recent.filter((id) => !ids.has(id)));
          if (route.page === 'doc' && ids.has(route.id)) back();
          else render();
        }
      )
  );
}
const disruptive = new Set([
  'nav',
  'folder',
  'add-folder',
  'folder-menu',
  'settings',
  'search',
  'new',
  'open',
]);
async function handle(button) {
  const action = button.dataset.action,
    id = button.dataset.id;
  const item = itemById(id);
  if (saving) return;
  if (editor && disruptive.has(action)) {
    if (dirty())
      return confirmDiscard(() => {
        render();
        handle(button);
      });
    editor = null;
    render();
  }
  switch (action) {
    case 'check-updates':
      return checkUpdates();
    case 'stop-update':
      return cancelUpdate();
    case 'attach':
      return attachFiles();
    case 'preview-file':
      return previewAttachment(id);
    case 'save-file':
      return saveFile(id);
    case 'remove-file':
      return removeAttachment(id);
    case 'collapse':
      document.body.classList.toggle('collapsed');
      break;
    case 'close':
      dialog.close();
      break;
    case 'nav':
      navigate(id, '', id === 'recent' ? { sort: 'recent' } : {});
      break;
    case 'folder-article':
    case 'folder-asset':
    case 'folder-checklist':
    case 'folder-credential':
    case 'folder':
      navigate('collection', id, { filter: action.slice(7) });
      break;
    case 'folder-menu':
      popup(
        button,
        option('edit-folder', 'Edit folder', 'pencil', id) +
          option('delete-folder', 'Delete folder', 'trash-2', id, false, 'danger')
      );
      break;
    case 'add-folder':
      folderForm();
      break;
    case 'edit-folder':
      folderForm(collection(id));
      break;
    case 'delete-folder':
      confirmAction(
        'Delete folder?',
        'Documents in “' +
          collection(id).name +
          '” will become unfiled. You can still find them in your library or trash.',
        'Delete folder',
        () =>
          change(
            (s) => {
              s.collections = s.collections.filter((c) => c.id !== id);
              s.items.forEach((i) => {
                if (i.collectionId === id) i.collectionId = '';
              });
            },
            () => navigate()
          )
      );
      break;
    case 'search':
      search();
      break;
    case 'results':
      navigate('search', '', { search: $('#query').value.trim(), sort: 'relevance' });
      break;
    case 'settings':
      settings();
      break;
    case 'show-folder':
      await api.showFolder();
      break;
    case 'remove-examples':
      purge(
        new Set(
          state.items
            .filter((i) => i.type !== 'credential' && i.id.startsWith('sample-'))
            .map((i) => i.id)
        )
      );
      break;
    case 'new-menu':
      popup(
        button,
        Object.entries(types)
          .map(([t, type]) =>
            act(
              'new',
              type.name,
              typeIcon(t) +
                `<div><strong>${type.name}</strong><span class="sub">${type.help}</span></div>`,
              'new-type',
              t
            )
          )
          .join('')
      );
      break;
    case 'new':
      begin(id || 'article');
      break;
    case 'add-credential':
      begin('credential', null, false, item);
      break;
    case 'link-credential':
      begin('asset', item);
      $('.link-editor').open = true;
      $('#link-search').value = 'Credential';
      $('#link-search').dispatchEvent(new Event('input', { bubbles: true }));
      $('#link-search').select();
      $('.link-editor').scrollIntoView({ block: 'center' });
      break;
    case 'reveal':
      await toggleCredential(button);
      break;
    case 'generate': {
      const input = $('#password');
      const generate = async () => {
        const password = await api.generatePassword();
        if (!input.isConnected || !editor || saving) return;
        hideCredential();
        input.value = password;
        editor.changed = true;
        input.focus();
        toast('Password generated. Save the credential to keep it.');
      };
      if (input.value) {
        confirmAction(
          'Replace password?',
          'The unsaved password in this field will be replaced.',
          'Generate',
          () => generate().catch(fail)
        );
      } else await generate();
      break;
    }
    case 'copy-username':
    case 'copy-password': {
      const isPassword = action === 'copy-password';
      await api.copyCredential(id, isPassword ? 'password' : 'username');
      toast(isPassword ? 'Password copied' : 'Username copied');
      break;
    }
    case 'edit':
      begin(item.type, item);
      break;
    case 'duplicate':
      begin(item.type, item, true);
      break;
    case 'open':
      navigate('doc', id);
      break;
    case 'back':
      back();
      break;
    case 'save':
      saveEditor();
      break;
    case 'star':
      modify(
        id,
        (i) => (i.favorite = !i.favorite),
        item.favorite ? 'Removed from favorites' : 'Added to favorites'
      );
      break;
    case 'reset':
      confirmAction('Reset checklist?', 'All steps will be marked incomplete.', 'Reset', () =>
        modify(id, (i) => i.steps.forEach((s) => (s.done = false)), 'Checklist reset', true)
      );
      break;
    case 'trash':
      markDeleted(id, false);
      break;
    case 'restore':
      markDeleted(id, true);
      break;
    case 'purge':
      purge(new Set([id]));
      break;
    case 'empty-trash':
      purge(new Set(state.items.filter((i) => i.deletedAt).map((i) => i.id)));
      break;
    case 'move':
      modal(
        'Move to folder',
        `<div class="settings-actions">${[...state.collections, { id: '', name: 'Unfiled' }].map((c) => option('destination', c.name, 'folder', c.id, c.id === item.collectionId)).join('')}</div>`
      );
      dialog.dataset.source = id;
      break;
    case 'destination':
      modify(dialog.dataset.source, (i) => (i.collectionId = id), 'Document moved', true);
      break;
    case 'tag':
      navigate('library', '', { tag: id });
      break;
    case 'item-menu':
      itemMenu(button, item);
      break;
    case 'layout':
      layout = id;
      localStorage.setItem('layout', id);
      dashboard();
      break;
    case 'filter': {
      const scope =
        route.page === 'collection'
          ? active().filter((i) => (i.collectionId || '') === route.id)
          : active();
      const tags = [...new Set(scope.flatMap((i) => i.tags))].sort();
      popup(
        button,
        '<h4>Document type</h4>' +
          option('type-filter', 'All types', 'files', '', !route.filter) +
          Object.entries(types)
            .map(([t, type]) => option('type-filter', type.name, type.icon, t, route.filter === t))
            .join('') +
          (tags.length
            ? '<hr><h4>Tags</h4>' +
              tags.map((t) => option('tag-filter', t, 'tag', t, route.tag === t)).join('')
            : '')
      );
      break;
    }
    case 'sort': {
      const choices = [
        ['updated', 'Last updated', 'clock-3'],
        ['title', 'Name (A–Z)', 'arrow-down'],
        ['oldest', 'Oldest created', 'history'],
      ];
      if (route.page === 'recent') choices.unshift(['recent', 'Last opened', 'eye']);
      if (route.page === 'search') choices.unshift(['relevance', 'Relevance', 'search']);
      popup(
        button,
        choices
          .map(([value, name, symbol]) => option('sort-by', name, symbol, value, route.sort === value))
          .join('')
      );
      break;
    }
    case 'sort-by':
      route.sort = id;
      dashboard();
      break;
    case 'type-filter':
      route.filter = id;
      dashboard();
      break;
    case 'tag-filter':
      route.tag = route.tag === id ? '' : id;
      dashboard();
      break;
    case 'clear-tag':
      route.tag = '';
      dashboard();
      break;
    case 'clear-filter':
      route.tag = route.filter = '';
      dashboard();
      break;
    case 'format':
      format(id);
      break;
    case 'preview':
      togglePreview();
      break;
    case 'append':
      $('#entries').insertAdjacentHTML('beforeend', entryHTML(editor.item.type));
      $('.entry:last-child input:not([type=checkbox])').focus();
      editor.changed = true;
      break;
    case 'up':
    case 'down':
    case 'remove-entry': {
      const entry = button.closest('.entry');
      if (action === 'up') entry.previousElementSibling?.before(entry);
      if (action === 'down') entry.nextElementSibling?.after(entry);
      if (action === 'remove-entry') entry.remove();
      editor.changed = true;
      break;
    }
  }
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-action]');
  const anchor = e.target.closest('a[href]');
  const row = e.target.closest('[data-open]');
  menu.hidden = true;
  if (button) handle(button).catch(fail);
  else if (anchor) {
    e.preventDefault();
    api.openURL(anchor.href).catch(fail);
  } else if (row) navigate('doc', row.dataset.open);
});
document.addEventListener('input', (e) => {
  if (!editor || !main.contains(e.target)) return;
  if (e.target.id === 'link-search') {
    const query = e.target.value.toLowerCase();
    $$('.link-options label').forEach(
      (label) => (label.hidden = !label.textContent.toLowerCase().includes(query))
    );
  } else {
    editor.changed = true;
    if (e.target.closest('.link-options'))
      $('#related-count').textContent = $$('.link-options input:checked').length;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-step]')) {
    const { checked, dataset } = e.target;
    modify(route.id, (i) => (i.steps[dataset.step].done = checked), '', true);
  }
});
document.addEventListener('keydown', (e) => {
  const cmd = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (k === 'escape' && !menu.hidden) {
    menu.hidden = true;
    e.preventDefault();
    return;
  }
  const scope = !menu.hidden ? '#menu button' : dialog.open ? '#matches .match' : null;
  if (scope && (k === 'arrowup' || k === 'arrowdown') && e.target.matches(scope)) {
    e.preventDefault();
    const matches = $$(scope),
      pos = matches.indexOf(e.target) + (k === 'arrowup' ? -1 : 1);
    if (pos < 0 && dialog.open) $('#query')?.focus();
    else matches.at(pos % matches.length)?.focus();
    return;
  }
  if (dialog.open || !state || saving) return;
  if (cmd && k === 's' && editor) {
    e.preventDefault();
    saveEditor();
  } else if (cmd && k === 'n' && !editor) {
    e.preventDefault();
    begin('article');
  } else if (cmd && editor && e.target.id === 'body' && ['b', 'i'].includes(k)) {
    e.preventDefault();
    format(k === 'b' ? 'bold' : 'italic');
  } else if (!editor && ((cmd && k === 'k') || (!cmd && k === '/'))) {
    e.preventDefault();
    menu.hidden = true;
    search();
  } else if (k === 'escape' && (editor || route.page === 'doc')) back();
  else if (k === 'enter' && e.target.matches('.entry input:not([type=checkbox])')) {
    e.preventDefault();
    $('[data-action=append]').click();
  }
});
window.addEventListener('resize', () => (menu.hidden = true));
main.addEventListener('scroll', () => (menu.hidden = true));
window.addEventListener('beforeunload', (e) => {
  if (dirty() || saving) {
    e.preventDefault();
    e.returnValue = false;
  }
});

async function start(stateFromUnlock) {
  state = stateFromUnlock;
  if (!state) {
    const initial = library.starter();
    await api.save(initial);
    state = initial;
  }
  const guide = itemById('sample-guide');
  if (
    guide?.type === 'article' &&
    (guide.body.includes('Create a collection with the plus next to Collections.') ||
      guide.body.endsWith(
        '> Folio stores unencrypted files on this device. Keep passwords in your password manager.'
      ))
  ) {
    guide.body = library.starter().items.find((i) => i.id === 'sample-guide').body;
  }
  render();
}
securityStart().catch((e) => {
  main.innerHTML = `<div class="empty"><h2>Couldn’t open Folio</h2><p>${esc(e.message)}</p>
    ${api ? act('show-folder', 'Show data folder', 'Show data folder', 'secondary') : ''}</div>`;
});
