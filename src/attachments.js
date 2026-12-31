'use strict';

// File content stays in the main process until an explicit preview or export.
function fileSize(bytes) {
  if (bytes < 1024) return bytes + (bytes === 1 ? ' byte' : ' bytes');
  const scale = bytes < 1024 * 1024 ? 1024 : 1024 * 1024;
  return Number((bytes / scale).toFixed(1)) + (scale === 1024 ? ' KiB' : ' MiB');
}

function attachmentBytes(replacement = null, extra = []) {
  const sizes = new Map();
  for (const item of state.items) {
    if (item.id === replacement?.id) continue;
    for (const file of item.attachments || []) sizes.set(file.id, file.size);
  }
  for (const file of [...(replacement?.attachments || []), ...extra]) sizes.set(file.id, file.size);
  return [...sizes.values()].reduce((total, size) => total + size, 0);
}

function attachButton() {
  return act('attach', 'Attach files', icon('paperclip', 16) + 'Attach files', 'secondary');
}

function attachmentBadge(item) {
  const count = item.attachments?.length;
  return count
    ? `<span class="attachment-badge" title="${count} attached">${icon('paperclip', 13)}${count}</span>`
    : '';
}

function attachmentRow(file, editing, deleted) {
  const ext = file.name.split('.').at(-1).toLowerCase();
  const image = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext);
  const text = ['txt', 'md', 'csv', 'tsv', 'log', 'json', 'xml'].includes(ext);
  const style =
    ext === 'pdf'
      ? 'pdf'
      : image
        ? 'image'
        : ['csv', 'xls', 'xlsx', 'ods', 'numbers'].includes(ext)
          ? 'sheet'
          : 'doc';
  const title = esc(file.name);
  const view = !deleted && !editing;
  const preview = view && (image || text || ext === 'pdf');
  const label = `<span class="file-name" title="${title}">${title}</span>`;
  return `<div class="attachment-row">
    <span class="file-type ${style}">${esc(ext === 'properties' ? 'PROPS' : ext.toUpperCase())}</span>
    <div class="file-info">
    ${preview ? act('preview-file', 'Preview ' + file.name, label, 'file-link', file.id) : label}
    <span class="sub">${fileSize(file.size)}</span>
    </div>
    ${preview ? small('preview-file', 'Preview ' + file.name, 'eye', file.id) : ''}
    ${view ? act('save-file', 'Save an unencrypted copy of ' + file.name, icon('download', 15) + 'Save a copy', 'subtle', file.id) : ''}
    ${!deleted ? small('remove-file', 'Remove ' + file.name, 'x', file.id) : ''}
  </div>`;
}

function attachmentSection(item, editing = false) {
  const files = item.attachments || [];
  if (!editing && !files.length) return '';
  const heading = editing ? 'h3' : 'h2';
  return `<section class="attachments">
    <div class="actions">
    <${heading}>Attachments</${heading}><span class="count">${files.length}</span>
    <div class="spacer"></div>${editing ? attachButton() : ''}
    </div>
    ${files.length ? `<div class="attachment-list">${files.map((file) => attachmentRow(file, editing, item.deletedAt)).join('')}</div>` : ''}
    <p class="sub">${
      editing
        ? `${item.type === 'asset' ? 'Attach configs (.unifi, .unf, .cfg, .conf), backups or documents. ' : ''}Up to 25 MiB each. ${fileSize(attachmentBytes(item))} of 100 MiB used across your library.`
        : item.deletedAt
          ? 'Restore this record to access its files.'
          : 'Files are encrypted in Folio. Copies saved outside Folio are unencrypted.'
    }</p>
  </section>`;
}

function updateEditorFiles(files) {
  if (files.length) editor.item.attachments = files;
  else delete editor.item.attachments;
  editor.changed = true;
  $('.edit .attachments').outerHTML = attachmentSection(editor.item, true);
  $('.edit [data-action=attach]').focus({ preventScroll: true });
}

async function attachFiles() {
  const draft = editor;
  const record = draft?.item ?? itemById(route.id);
  if (!record || record.deletedAt) return;
  const existing = record.attachments || [];
  const selected = await api.pickAttachments(existing.map((file) => file.id));
  if (!selected.length || !state || editor !== draft || (!draft && itemById(route.id) !== record))
    return;
  if (attachmentBytes(record, selected) > 100 * 1024 * 1024) {
    return toast('Attachments can total 100 MiB, including trash. Remove files or select fewer.', true);
  }
  const files = existing.concat(selected);
  if (draft) return updateEditorFiles(files);
  await modify(
    record.id,
    (item) => {
      item.attachments = files;
    },
    selected.length === 1 ? 'File attached' : selected.length + ' files attached',
    true
  );
  $('.attachments')?.scrollIntoView({ block: 'nearest' });
}

function removeAttachment(id) {
  const record = editor?.item ?? itemById(route.id);
  const file = record?.attachments?.find((file) => file.id === id);
  if (!file || record.deletedAt) return;
  const files = record.attachments.filter((entry) => entry.id !== id);
  if (editor) return updateEditorFiles(files);
  confirmAction(
    'Remove attachment?',
    `Remove “${file.name}” from this record? The original file and earlier backups will stay intact.`,
    'Remove',
    () =>
      modify(
        record.id,
        (item) => {
          if (files.length) item.attachments = files;
          else delete item.attachments;
        },
        'Attachment removed',
        true
      )
  );
}

let previewURL;
function clearFilePreview() {
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = null;
  $('.file-content')?.replaceChildren();
}

async function previewAttachment(id) {
  const record = itemById(route.id);
  const file = record?.attachments?.find((file) => file.id === id);
  if (!file || record.deletedAt) return;
  const result = await api.previewAttachment(record.id, id);
  if (result.separateWindow || !state || record !== itemById(route.id) || editor) return;
  clearFilePreview();
  modal(
    file.name,
    `<div class="file-content"></div>
    <div class="actions end"><span class="sub">${result.truncated ? 'First 256 KiB shown' : fileSize(file.size)}</span>
    <div class="spacer"></div>${act('save-file', 'Save an unencrypted copy', icon('download', 16) + 'Save a copy', 'secondary', id)}</div>`,
    'file-preview'
  );
  const content = $('.file-content');
  if (result.text !== undefined) {
    const pre = document.createElement('pre');
    pre.textContent = result.text || 'This file is empty.';
    content.append(pre);
  } else {
    const image = new Image();
    previewURL = URL.createObjectURL(new Blob([result.bytes], { type: result.type }));
    image.alt = file.name;
    image.onerror = () => {
      content.textContent = 'Could not preview this image. Save a copy to open it in another app.';
    };
    image.src = previewURL;
    content.append(image);
  }
}

async function saveFile(id) {
  if (await api.saveAttachment(route.id, id)) {
    if (dialog.open) dialog.close();
    toast('Unencrypted copy saved');
  }
}
