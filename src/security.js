'use strict';

// This script runs before app.js. Start after the renderer has defined the shared view helpers.
function passwordField(id, label, creating = false, optional = false) {
  return `<label class="master-field" for="${id}">${esc(label)}
    <input id="${id}" type="password" ${optional ? '' : 'required'} maxlength="1024" spellcheck="false"
     autocapitalize="off" autocomplete="${creating ? 'new-password' : 'current-password'}">
  </label>`;
}

function securitySettings() {
  return `<h3>Vault security</h3>
    <p>Folio locks after 5 minutes of inactivity and when your computer locks or sleeps. Use ${key} Shift L to lock now.</p>
    <div class="settings-actions">
      ${option('change-password', 'Change master password', 'key-round')}
      ${option('lock', 'Lock Folio', 'lock-keyhole')}
    </div>`;
}

function guardForm(form, onSubmit) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type=submit]');
    if (submit.disabled) return;
    const message = form.querySelector('[role=alert]');
    const idle = submit.textContent;
    message.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Please wait…';
    const inputs = [...form.querySelectorAll('input')];
    inputs.forEach((input) => (input.readOnly = true));
    try {
      if (form.querySelector('#master-confirm')) {
        const pass = $('#master-password').value;
        if ([...pass].length < 12 || !pass.trim())
          throw new Error('Choose a master password of at least 12 characters.');
        if (pass !== $('#master-confirm').value) throw new Error('The two passwords do not match.');
      }
      await onSubmit();
      inputs.forEach((input) => (input.value = ''));
    } catch (error) {
      message.textContent = error.message || 'Please try again.';
      if (!form.querySelector('#master-confirm')) inputs[0].select();
    } finally {
      inputs.forEach((input) => (input.readOnly = false));
      submit.textContent = idle;
      submit.disabled = false;
    }
  });
}

function showGate(mode) {
  const create = mode !== 'locked',
    legacy = mode === 'legacy';
  document.body.className = 'locked';
  main.innerHTML = `<section class="gate">
    <div class="cover alpine"></div>
    <div class="gate-inner">
    <div class="gate-brand"><img alt="" src="assets/folio.svg">Folio</div>
    <h1>${create ? 'Protect your library' : 'Unlock Folio'}</h1>
    <p>${
      legacy
        ? 'Set a master password to encrypt your existing library and automatic backups. Folio will remove its old plaintext copies after verification. Other JSON exports stay unencrypted.'
        : mode === 'recovery'
          ? 'No active library was found. Your encrypted recovery copies will be kept in a Previous folder under Backups. After setup, use Settings → Import backup with the original password.'
          : create
            ? 'Create a master password to encrypt your documents, credentials and backups on this device.'
            : 'Enter your master password to open the library on this device.'
    }</p>
    <form id="security-form">
      ${passwordField('master-password', create ? 'Master password · 12 characters minimum' : 'Master password', create)}
      ${create ? passwordField('master-confirm', 'Confirm master password', true) : ''}
      ${create ? `<p class="notice">${icon('circle-alert', 16)}<span>Keep this password somewhere safe. Folio can’t recover it or reset a locked library.</span></p>` : ''}
      <p role="alert"></p>
      <button class="primary" type="submit">${legacy ? 'Encrypt existing library' : create ? 'Create encrypted library' : 'Unlock library'}</button>
    </form>
    ${create ? '' : act('recovery-help', 'Can’t unlock?', 'Can’t unlock?', 'subtle recovery-help')}
    </div>
  </section>`;
  $('#master-password').focus();
  guardForm($('#security-form'), async () => {
    let data;
    try {
      data = await (create
        ? api.setup($('#master-password').value)
        : api.unlock($('#master-password').value));
    } catch (error) {
      const modeNow = await api.status();
      if (modeNow === 'locked' && create) {
        showGate('locked');
        $('#security-form [role=alert]').textContent =
          'Your password was set. Unlock again to finish migration. ' + error.message;
        return;
      }
      throw error;
    }
    await openLibrary(data);
  });
}

async function openLibrary(data) {
  await start(data);
  document.body.classList.remove('locked');
  try {
    const draft = await api.takeDraft();
    if (!draft) return;
    route = draft.route;
    historyStack = draft.history;
    editor = draft.editor;
    render();
    const inputs = $$('.edit input, .edit textarea, .edit select');
    if ($('#entries'))
      $('#entries').innerHTML = draft.entries
        .map((entry) => entryHTML(editor.item.type, entry))
        .join('');
    for (const [id, value] of Object.entries(draft.fields)) {
      const el = document.getElementById(id);
      if (el && inputs.includes(el)) el.value = value;
    }
    for (const box of $$('.link-options input')) box.checked = draft.links.includes(box.value);
    if ($('#related-count')) $('#related-count').textContent = draft.links.length;
    for (const radio of $$('input[name=cover]')) radio.checked = radio.value === draft.cover;
    main.scrollTop = draft.scroll;
    toast('Unsaved draft restored');
  } catch {
    toast('Your library opened, but the unsaved draft could not be restored.', true);
  }
}

// Preserve only the editor under the vault key, in memory, across an in-session lock.
// Never serialize input markup or include master password fields in a draft.
function captureDraft() {
  if (!dirty() || !$('#title') || saving) return null;
  const fields = {};
  for (const id of [
    'title',
    'tags',
    'collection',
    'username',
    'url',
    'password',
    'body',
    ...library.assetDefaults.map(([id]) => 'asset-' + id),
  ]) {
    const el = document.getElementById(id);
    if (el) fields[id] = el.value;
  }
  const entries = $$('.entry').map((el) =>
    editor.item.type === 'asset'
      ? { label: el.querySelector('.field-label').value, value: el.querySelector('.field-value').value }
      : { text: el.querySelector('.step').value, done: el.querySelector('input').checked }
  );
  return {
    route,
    history: historyStack,
    editor,
    fields,
    entries,
    scroll: main.scrollTop,
    links: $$('.link-options input:checked').map((box) => box.value),
    cover: $('input[name=cover]:checked')?.value,
  };
}

function scrub() {
  let snapshot = null;
  try {
    snapshot = captureDraft();
  } finally {
    document.body.className = 'locked';
    hideCredential();
    clearFilePreview();
    state = undefined;
    editor = null;
    saving = false;
    historyStack = [];
    route = { ...defaults };
    if (dialog.open) dialog.close();
    for (const el of [main, dialog, $('#side'), $('#bar'), menu, $('#toast')]) el.replaceChildren();
    menu.hidden = $('#toast').hidden = true;
    api.finishLock(snapshot).catch(() => {
      /* Main also has a fail-closed timeout. */
    });
  }
}

function changePasswordDialog() {
  modal(
    'Change master password',
    `<p>Folio will update the library and all automatic recovery copies. Previously exported backups still require the password used to create them.</p>
    <form id="change-form">
    ${passwordField('current-password', 'Current master password')}
    ${passwordField('master-password', 'New password · 12 characters minimum', true)}
    ${passwordField('master-confirm', 'Confirm new password', true)}
    <p role="alert"></p>
    <div class="actions end">${act('close', 'Cancel', 'Cancel', 'secondary')}<button type="submit" class="primary">Change password</button></div></form>`
  );
  $('#current-password').focus();
  guardForm($('#change-form'), async () => {
    await api.changePassword($('#current-password').value, $('#master-password').value);
    dialog.close();
    toast('Master password changed');
  });
}
function importDialog() {
  modal(
    'Import backup',
    `<p>Use the password that protected the backup when it was exported. Leave the field blank for a backup from this vault or a Folio 1.0 JSON file.</p>
    <form id="import-form">
      ${passwordField('backup-password', 'Backup password (optional)', false, true)}
      <p role="alert"></p>
      <div class="actions end">${act('close', 'Cancel', 'Cancel', 'secondary')}<button type="submit" class="primary">Choose backup</button></div>
    </form>`
  );
  $('#backup-password').focus();
  guardForm($('#import-form'), async () => {
    const restored = await api.importBackup($('#backup-password').value);
    if (!restored) return;
    state = restored;
    remember([]);
    navigate();
    toast('Library restored and encrypted');
  });
}

async function securityStart() {
  if (!api) throw new Error('Open Folio from the desktop app to access your library.');
  api.onLock(scrub);
  api.onUpdateProgress(updateProgress);
  let lastActivity = 0;
  function touch(e) {
    if (!e.isTrusted || !state || Date.now() - lastActivity < 2000) return;
    lastActivity = Date.now();
    api.activity().catch(() => {});
  }
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input'])
    document.addEventListener(type, touch, { passive: true, capture: true });
  document.addEventListener(
    'keydown',
    (e) => {
      if (state && (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        e.stopImmediatePropagation();
        api.lock().catch(fail);
      }
    },
    true
  );
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      clearFilePreview();
      dialog.querySelectorAll('input[type=password]').forEach((field) => (field.value = ''));
    }
  });
  dialog.addEventListener('cancel', (e) => {
    if (dialog.querySelector('button[type=submit]:disabled')) e.preventDefault();
  });
  document.addEventListener(
    'click',
    async (event) => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action === 'close' && dialog.querySelector('button[type=submit]:disabled')) {
        event.stopImmediatePropagation();
        return;
      }
      if (!['recovery-help', 'lock', 'change-password', 'export', 'import'].includes(action)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      try {
        if (action === 'recovery-help') {
          modal(
            'Recovering your library',
            `<p>The master password cannot be reset. Check the password and keyboard layout. If you have an encrypted backup and know its password, import it into a fresh Folio library on another computer or OS account.</p>
          <p>Keep a copy of your data folder before making any changes. Your database is called <strong>folio.vault</strong>.</p>
          ${option('show-folder', 'Show data folder', 'folder-open')}`
          );
        } else if (action === 'lock') await api.lock();
        else if (action === 'change-password') changePasswordDialog();
        else if (action === 'import') importDialog();
        else if (await api.exportBackup()) {
          dialog.close();
          toast('Encrypted backup exported');
        }
      } catch (error) {
        dialog.close();
        toast(error.message, true);
      }
    },
    true
  );
  appVersion = await api.version();
  const status = await api.status();
  if (status === 'open') await openLibrary(await api.load());
  else showGate(status);
}
