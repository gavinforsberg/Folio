'use strict';

// Shared by the desktop renderer and the model tests.
const library = (() => {
  const types = {
    article: { name: 'Article', icon: 'file-text', help: 'Write notes or a how-to guide' },
    asset: { name: 'Asset', icon: 'monitor', help: 'Record equipment and its details' },
    checklist: { name: 'Checklist', icon: 'square-check-big', help: 'Track a repeatable process' },
    credential: { name: 'Credential', icon: 'key-round', help: 'Save a login and link it to assets' },
  };
  const colors = ['#427cf4', '#9465de', '#18a880', '#ed9340', '#e45d79', '#677383', '#21a4c3'];
  const covers = ['alpine', 'desert', 'forest'];
  function blank(type, collectionId = '') {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      title: '',
      collectionId,
      type,
      body: '',
      tags: [],
      favorite: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      steps: [],
      fields: [],
      links: [],
      cover: covers[Object.keys(types).indexOf(type) % covers.length],
      ...(type === 'credential' ? { username: '', url: '' } : {}),
    };
  }

  function starter() {
    const collections = ['Home Lab', 'Personal', 'Household', 'Projects', 'Resources'].map(
      (name, index) => ({
        id: 'folder-' + index,
        name,
        color: colors[index],
        icon: 'folder',
      })
    );
    function example(id, type, title, collection, age, body, tags, links = [], details = [], cover) {
      const updatedAt = new Date(Date.now() - age * 60000).toISOString();
      return {
        ...blank(type, collections[collection].id),
        id: 'sample-' + id,
        title,
        body,
        tags,
        favorite: !!cover,
        cover: cover || covers[collection % 3],
        links: links.map((link) => 'sample-' + link),
        fields: type === 'asset' ? details.map(([label, value]) => ({ label, value })) : [],
        steps: type === 'checklist' ? details.map((text) => ({ text, done: false })) : [],
        createdAt: updatedAt,
        updatedAt,
      };
    }
    const items = [
      example(
        'network',
        'article',
        'Home network overview',
        0,
        12,
        'The router, network switch and storage server live on the shelf in the office. A second access point covers the far end of the house.\n\n## Layout\n- Router → main switch → office, living room and upstairs access point\n- The NAS connects directly to the switch.\n- Visitors use the guest network.\n\n## Address plan\nThe router uses `192.168.20.1`. Reserved devices use the first 50 addresses. The DHCP pool starts at `192.168.20.100`.\n\n> Example network. Replace these details with your own before using this guide.',
        ['network', 'wifi'],
        ['router', 'nas'],
        [],
        'alpine'
      ),
      example(
        'nas',
        'asset',
        'Synology NAS',
        0,
        43,
        'Shared storage for photos and project archives. The labeled drive trays correspond to the bay numbers in the storage dashboard.',
        ['storage', 'hardware'],
        ['backup'],
        [
          ['Model', 'DS923+'],
          ['Location', 'Office shelf'],
          ['IP address', '192.168.20.12'],
          ['Drive bays', '4 × 8 TB'],
          ['Hostname', 'archive.local'],
        ]
      ),
      example(
        'trip',
        'checklist',
        'Travel checklist',
        1,
        135,
        'A reusable packing list for a week away. Reset the list before each new trip.',
        ['travel', 'packing'],
        [],
        [
          'Confirm reservations and save an offline copy',
          'Pack identification and tickets',
          'Download maps for the destination',
          'Pack a charger and travel adapter',
          'Water plants and take out the trash',
          'Lock the doors and windows',
        ],
        'desert'
      ),
      example(
        'paint',
        'article',
        'Paint colors & finishes',
        2,
        245,
        '## Living room\nWarm white, eggshell finish. The leftover can is labeled **LR** in the garage.\n\n## Office\nSoft sage on the accent wall. Use the same warm white as the living room on the other walls.\n\n## Trim\nSatin white throughout the house.',
        ['renovation', 'paint']
      ),
      example(
        'backup',
        'checklist',
        'Monthly backup routine',
        0,
        398,
        'Reserve a quiet hour at the start of each month. Use a separate temporary folder for test restores.',
        ['backup', 'storage'],
        ['nas'],
        [
          'Review the last month of backup logs',
          'Connect the rotating archive drive',
          'Run the archive job',
          'Restore a small sample to a test folder',
          'Open the restored files and compare them to the originals',
          'Eject and store the archive drive',
        ]
      ),
      example(
        'desk',
        'asset',
        'Office workstation',
        3,
        1445,
        'The dock is mounted underneath the desk, on the left. Display cables are labeled to match their inputs.',
        ['desk', 'hardware'],
        ['network'],
        [
          ['Processor', '8 cores'],
          ['Memory', '32 GB'],
          ['Storage', '2 TB SSD'],
          ['Displays', 'Two 27-inch monitors'],
        ],
        'forest'
      ),
      example(
        'router',
        'asset',
        'Main router',
        0,
        2000,
        'The modem connects to the blue WAN port. Port 1 connects to the switch.',
        ['network'],
        ['network'],
        [
          ['Location', 'Office shelf'],
          ['IP address', '192.168.20.1'],
          ['Hostname', 'gateway.local'],
        ]
      ),
      example(
        'garden',
        'article',
        'Garden layout',
        2,
        3100,
        '## North bed\nPut the peas along the trellis and the lettuces in front.\n\n## Patio\nKeep the mint in a separate pot. Move the basil into afternoon shade in July.',
        ['garden']
      ),
      example(
        'scan',
        'checklist',
        'Photo scanning workflow',
        3,
        4500,
        'Work through one envelope at a time to preserve the original order.',
        ['archive', 'photos'],
        ['nas'],
        [
          'Write down the envelope date',
          'Scan both sides of annotated photos',
          'Rename the files in sequence',
          'Check orientation and edges',
          'Copy the folder to the archive',
        ]
      ),
      example(
        'guide',
        'article',
        'Getting started with Folio',
        4,
        5800,
        'Choose **New document** for an article, or use the arrow beside it to add an asset, checklist or credential.\n\n## Organize your library\nChoose **New folder** in Library. Open a folder or select a count to see just its assets, articles, credentials or checklists. Star a document to keep it on the Library page. Edit its cover to pick a different landscape.\n\n## Find and connect\nUse the search box for titles, text, tags, steps or fields. In the editor, choose **Related documents** to connect a guide to the equipment it describes.\n\n## Store a login\nOpen an asset and choose **Add credential** to link a new login. The password stays hidden until you reveal it. Keep passwords in the password field, since other fields are searchable.\n\n## Start fresh\nOpen **Settings** to remove the unedited examples. Edits to a sample turn it into your own document. You can also export an encrypted backup there.\n\n> Keep your master password in a safe place. You need it to open your library and its backups.',
        ['folio', 'guide']
      ),
      example(
        'car',
        'asset',
        'Family car',
        1,
        8000,
        'The maintenance booklet stays in the glove compartment. The winter tire set is stored on the upper garage rack.',
        ['car'],
        [],
        [
          ['Year', '2022'],
          ['Color', 'Deep blue'],
          ['Next service', '45,000 miles'],
        ]
      ),
      example(
        'books',
        'article',
        'Reading list',
        4,
        10080,
        '## Essays\n- The Art of the Commonplace\n- A Sand County Almanac\n\n## Fiction\n- The Left Hand of Darkness\n- Piranesi',
        ['books']
      ),
    ];
    return { version: 1, collections, items };
  }

  // Treat relationships as bidirectional, even if only one item stores the ID.
  const deviceTypes = [
    'Router',
    'Firewall',
    'Switch',
    'AP',
    'NAS',
    'UPS',
    'DVR',
    'NVR',
    'Printer',
    'Server',
    'Modem',
    'Gateway',
    'Camera',
    'Controller',
    'Workstation',
    'Laptop',
    'Other',
  ];
  const assetDefaults = [
    ['device', 'Device type', 'Choose or type a device'],
    ['ip', 'IP address', '192.168.1.1'],
    ['manufacturer', 'Manufacturer', 'Manufacturer'],
    ['model', 'Model', 'Model name or number'],
    ['serial', 'Serial number', 'Serial number'],
    ['mac', 'MAC address', '00:11:22:33:44:55'],
    ['hostname', 'Hostname', 'gateway.local'],
    ['location', 'Location', 'Room or rack'],
  ];

  // Reuse existing fields. Keep original labels, repeated fields and custom values.
  function assetForm(fields) {
    const custom = fields.slice();
    const standard = assetDefaults.map(([id, label, hint]) => {
      const index = custom.findIndex((f) => f.label.trim().toLowerCase() === label.toLowerCase());
      const existing = index < 0 ? null : custom.splice(index, 1)[0];
      return { id, label: existing?.label ?? label, hint, value: existing?.value ?? '' };
    });
    return { standard, custom };
  }

  function folderSummary(state) {
    const groups = new Map();
    for (const folder of [...state.collections, { id: '', name: 'Unfiled', color: colors[5] }]) {
      groups.set(folder.id, { folder, total: 0, article: 0, asset: 0, checklist: 0, credential: 0 });
    }
    for (const item of state.items) {
      if (item.deletedAt) continue;
      const group = groups.get(item.collectionId || '');
      group.total++;
      group[item.type]++;
    }
    return [...groups.values()];
  }

  function related(state, item) {
    const chosen = new Set(item.links);
    return state.items.filter(
      (other) =>
        other.id !== item.id &&
        !other.deletedAt &&
        (chosen.has(other.id) || other.links.includes(item.id))
    );
  }
  function remove(state, ids) {
    state.items = state.items.filter((item) => !ids.has(item.id));
    for (const item of state.items) item.links = item.links.filter((id) => !ids.has(id));
  }
  function keepExample(state, item) {
    if (item.type === 'credential' || !item.id.startsWith('sample-')) return;
    const oldId = item.id;
    item.id = crypto.randomUUID();
    for (const other of state.items) {
      other.links = other.links.map((id) => (id === oldId ? item.id : id));
    }
  }
  function validCredentialUrl(text) {
    if (!text) return true;
    try {
      const url = new URL(text);
      return (
        /^https?:\/\/[^/]/i.test(text) &&
        !/[\x00-\x20\\]/.test(text) &&
        !url.username &&
        !url.password &&
        !!url.hostname &&
        text.length <= 4096
      );
    } catch {
      return false;
    }
  }
  function find(state, query) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const folders = new Map(state.collections.map((c) => [c.id, c.name]));
    return state.items
      .filter((item) => {
        if (item.deletedAt) return false;
        const haystack = [
          item.title,
          item.body,
          item.username,
          item.url,
          folders.get(item.collectionId),
          ...item.tags,
          ...item.fields.flatMap((f) => [f.label, f.value]),
          ...item.steps.map((s) => s.text),
          ...(item.attachments || []).map((file) => file.name),
        ]
          .join(' ')
          .toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .sort(
        (a, b) =>
          Number(b.title.toLowerCase().includes(query.toLowerCase())) -
            Number(a.title.toLowerCase().includes(query.toLowerCase())) ||
          b.updatedAt.localeCompare(a.updatedAt)
      );
  }

  return {
    types,
    colors,
    covers,
    blank,
    starter,
    find,
    related,
    deviceTypes,
    assetDefaults,
    assetForm,
    folderSummary,
    remove,
    keepExample,
    validCredentialUrl,
  };
})();
if (typeof module !== 'undefined') module.exports = library;
