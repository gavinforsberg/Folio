'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const markdown = require('../src/markdown.js');

test('headings, paragraphs, breaks and rules', () => {
  assert.equal(
    markdown('# Head\r\n## Part\r### Step\n\nFirst\nsecond\n---\nLast'),
    '<h1>Head</h1>\n<h2>Part</h2>\n<h3>Step</h3>\n<p>First<br>second</p>\n<hr>\n<p>Last</p>'
  );
  assert.equal(markdown('  \n\t'), '');
  assert.equal(markdown(null), '');
});

test('group sequential list items and blockquotes', () => {
  assert.equal(
    markdown('- red\n* blue\n1. first\n2) next\n> A\n> B\ntext'),
    '<ul><li>red</li><li>blue</li></ul>\n<ol><li>first</li><li>next</li></ol>\n' +
      '<blockquote>A<br>B</blockquote>\n<p>text</p>'
  );
});

test('mark emphasis without changing identifiers or unmatched delimiters', () => {
  assert.equal(
    markdown('**use *this* step** or _that_\nmy_host_name = *'),
    '<p><strong>use <em>this</em> step</strong> or <em>that</em><br>my_host_name = *</p>'
  );
  assert.equal(markdown('**no close'), '<p>**no close</p>');
});

test('inline and fenced code preserve punctuation, indentation and blank lines', () => {
  assert.equal(
    markdown('`a < b`\n```sh\n  **bold**\n\n&\n```\nafter'),
    '<p><code>a &lt; b</code></p>\n<pre><code>  **bold**\n\n&amp;</code></pre>\n<p>after</p>'
  );
  assert.equal(markdown('~~~\n# unfinished'), '<pre><code># unfinished</code></pre>');
});

test('accept explicit web links with escaped text and addresses', () => {
  assert.equal(
    markdown('[A < B](https://example.org/doc?a=1&b=2) [B](HTTP://example.org)'),
    '<p><a href="https://example.org/doc?a=1&amp;b=2">A &lt; B</a> <a href="http://example.org/">B</a></p>'
  );
  assert.equal(markdown('https://example.org'), '<p>https://example.org</p>');
});

test('raw markup, images, invalid addresses and non-web schemes stay inert', () => {
  const input = [
    '<script>alert(1)</script><img src="x" onerror="alert(1)">',
    '![photo](https://example.org/a.png)',
    '[a](javascript:alert(1)) [b](data:text/html,bad) [c](file:///tmp)',
    '[d](//host/) [e](https://invalid:port) [f](https://test/"onclick="bad)',
    '[<iframe>](mailto:test@example.org)',
    '```\n</code></pre><script>\n```',
  ].join('\n');
  const html = markdown(input);
  assert.doesNotMatch(html, /<(?:a\b|img|script|iframe)/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;\/code&gt;&lt;\/pre&gt;/);
});

test('large malformed runs do not require recursive parsing', () => {
  const input = '['.repeat(50_000) + '*x '.repeat(20_000) + '!'.repeat(50_000);
  assert.equal(markdown(input), '<p>' + input + '</p>');
});
