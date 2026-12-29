'use strict';

function updateProgress({ stage, version, percent, received, total }) {
  const panel = $('#update-panel');
  if (!panel || !dialog.open || !state) return;
  const headline = $('#update-status');
  const detail = $('#update-detail');
  const bar = $('#update-meter');
  if (stage === 'download') {
    headline.textContent = 'Downloading Folio ' + version;
    bar.value = percent;
    detail.textContent = fileSize(received) + ' of ' + fileSize(total) + '  ·  ' + percent + '%';
  } else if (stage === 'verify') {
    headline.textContent = 'Verifying Folio ' + version;
    detail.textContent = 'Checking the download against the signed release.';
    bar.removeAttribute('value');
  } else if (stage === 'install') {
    headline.textContent = 'Installing Folio ' + version;
    detail.textContent = 'Folio will close and restart. Your library stays on this device.';
    bar.removeAttribute('value');
    $('#stop-update').disabled = true;
  }
}

async function cancelUpdate() {
  const stop = $('#stop-update');
  if (!stop || stop.disabled) return;
  stop.disabled = true;
  $('#update-status').textContent = 'Cancelling update…';
  await api.cancelUpdate();
}

async function checkUpdates() {
  if (!state || editor || saving || $('#update-panel')) return;
  modal(
    'Software update',
    `<section id="update-panel">
    <h3 id="update-status" role="status">Checking GitHub for updates…</h3>
    <progress id="update-meter" aria-label="Update progress" max="100"></progress>
    <p id="update-detail">Only the release information and update files are requested.</p>
    <div class="actions end"><button id="stop-update" class="secondary" data-action="stop-update">Cancel</button></div>
  </section>`,
    'update-dialog'
  );
  const panel = $('#update-panel');
  $('#dialog [data-action=close]').hidden = true;
  $('#stop-update').focus();
  const escape = (event) => {
    event.preventDefault();
    cancelUpdate().catch(fail);
  };
  dialog.addEventListener('cancel', escape);
  let result;
  try {
    result = await api.checkForUpdates();
  } catch (error) {
    result = { status: 'error', message: error.message };
  } finally {
    dialog.removeEventListener('cancel', escape);
  }
  if (!state || !dialog.open || !panel.isConnected) return;
  if (result.status === 'cancelled') return settings();
  if (['mac', 'windows'].includes(result.status)) return;
  const error = result.status === 'error';
  const message = error
    ? result.message
    : result.status === 'manual'
      ? 'Folio cannot replace the app in this location. Open the verified ZIP in Finder and drag Folio.app into Applications.'
      : result.status === 'development'
        ? 'Folio ' +
          result.version +
          ' is available. Automatic installation is available in installed copies of Folio.'
        : 'Folio ' + appVersion + ' is installed. No newer stable release is available.';
  modal(
    error
      ? 'Update unsuccessful'
      : result.status === 'current'
        ? 'Folio is up to date'
        : 'Folio ' + result.version,
    `<p role="status">${esc(message)}</p><div class="actions end">
    ${act('settings', 'Back to Settings', 'Back to Settings', error ? 'secondary' : 'primary')}
    ${error ? act('check-updates', 'Try again', 'Try again', 'primary') : ''}
    </div>`,
    'update-dialog'
  );
}
