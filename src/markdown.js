// Folio's Markdown subset. Emit only fixed HTML tags and escaped user text.
(() => {
  'use strict';

  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = (text) => text.replace(/[&<>"']/g, (character) => entities[character]);
  const emphasis = {
    '*': ['<em>', '</em>'],
    _: ['<em>', '</em>'],
    '**': ['<strong>', '</strong>'],
    __: ['<strong>', '</strong>'],
    '***': ['<strong><em>', '</em></strong>'],
    ___: ['<strong><em>', '</em></strong>'],
  };

  function webLink(label, address) {
    try {
      const url = new URL(address);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        return `<a href="${escape(url.href)}">${escape(label)}</a>`;
      }
    } catch {
      // Leave malformed addresses visible as ordinary text.
    }
    return null;
  }

  function inline(line) {
    // Bound link lookahead and pair emphasis markers without recursion.
    const tokens =
      /`([^`]+)`|(?<!!)\[([^\[\]]{1,512})\]\((https?:\/\/[^\s"'<>\\()]{1,4096})\)|\*{1,3}|_{1,3}/gi;
    const chunks = [];
    const stack = [];
    let start = 0;
    for (const match of line.matchAll(tokens)) {
      const [token, code, label, address] = match;
      chunks.push(escape(line.slice(start, match.index)));
      start = match.index + token.length;
      if (code !== undefined) {
        chunks.push(`<code>${escape(code)}</code>`);
      } else if (address !== undefined) {
        chunks.push(webLink(label, address) ?? escape(token));
      } else {
        const before = line[match.index - 1] || ' ';
        const after = line[start] || ' ';
        const previous = stack.at(-1);
        if (token[0] === '_' && /\w/.test(before) && /\w/.test(after)) {
          chunks.push(token);
        } else if (previous?.token === token && !/\s/.test(before)) {
          const [open, close] = emphasis[token];
          chunks[stack.pop().index] = open;
          chunks.push(close);
        } else {
          // Unpaired delimiters stay literal.
          if (!/\s/.test(after)) stack.push({ token, index: chunks.length });
          chunks.push(token);
        }
      }
    }
    chunks.push(escape(line.slice(start)));
    return chunks.join('');
  }

  function markdown(text) {
    if (typeof text !== 'string' || !text) return '';
    const blocks = [];
    let group = '';
    let lines = [];
    let fence = '';

    function flush() {
      if (group === 'pre') {
        blocks.push(`<pre><code>${escape(lines.join('\n'))}</code></pre>`);
      } else if (group === 'ol' || group === 'ul') {
        blocks.push(`<${group}>${lines.map((line) => `<li>${line}</li>`).join('')}</${group}>`);
      } else if (group) {
        blocks.push(`<${group}>${lines.join('<br>')}</${group}>`);
      }
      group = '';
      lines = [];
    }

    function add(type, value) {
      if (group !== type) flush();
      group = type;
      lines.push(inline(value));
    }

    for (const raw of text.split(/\r\n?|\n/)) {
      const line = raw.trim();
      if (group === 'pre') {
        if (line === fence) flush();
        else lines.push(raw);
        continue;
      }

      const marker = /^(`{3,}|~{3,})/.exec(line);
      const heading = /^(#{1,3})\s+(\S[\s\S]*)$/.exec(line);
      const bullet = /^([-+*]|\d{1,9}[.)])\s+(\S[\s\S]*)$/.exec(line);
      if (marker) {
        flush();
        group = 'pre';
        fence = marker[1];
      } else if (!line) {
        flush();
      } else if (heading) {
        flush();
        const level = heading[1].length;
        blocks.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      } else if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
        flush();
        blocks.push('<hr>');
      } else if (bullet) {
        add(bullet[1].length === 1 ? 'ul' : 'ol', bullet[2]);
      } else if (line.startsWith('>')) {
        add('blockquote', line.slice(1).trimStart());
      } else {
        add('p', line);
      }
    }
    flush();
    return blocks.join('\n');
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = markdown;
  else globalThis.markdown = markdown;
})();
