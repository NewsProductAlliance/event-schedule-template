// Guards the Cloudflare Pages cache rules in /_headers.
// Zero-dependency: Node's built-in test runner + a tiny line parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const text = readFileSync(join(ROOT, '_headers'), 'utf8');

// Parse the _headers file into { path: { header: value } }.
// A line with no leading whitespace and no ':' before whitespace is a path;
// an indented "Name: value" line is a header for the most recent path.
function parseHeaders(src) {
  const rules = {};
  let current = null;
  for (const raw of src.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (/^\S/.test(raw)) {
      current = raw.trim();
      rules[current] = {};
    } else if (current) {
      const i = raw.indexOf(':');
      if (i > -1) rules[current][raw.slice(0, i).trim()] = raw.slice(i + 1).trim();
    }
  }
  return rules;
}

const rules = parseHeaders(text);

test('headshots are cached immutably for a long time', () => {
  const cc = rules['/assets/headshots/*']?.['Cache-Control'];
  assert.ok(cc, 'no Cache-Control rule for /assets/headshots/*');
  assert.match(cc, /immutable/, 'headshots should be immutable');
  const maxAge = Number((cc.match(/max-age=(\d+)/) || [])[1]);
  assert.ok(maxAge >= 86400, `headshot max-age should be long-lived, got ${maxAge}`);
});

test('mutable, same-URL resources are always revalidated (no stale-cache bug)', () => {
  for (const path of ['/', '/index.html', '/data.json']) {
    const cc = rules[path]?.['Cache-Control'];
    assert.ok(cc, `no Cache-Control rule for ${path}`);
    assert.doesNotMatch(cc, /immutable/, `${path} must not be immutable — it changes in place`);
    const maxAge = Number((cc.match(/max-age=(\d+)/) || ['', '999999'])[1]);
    assert.ok(maxAge === 0, `${path} should have max-age=0 so updates show without a hard reload, got ${maxAge}`);
    assert.match(cc, /must-revalidate|no-cache/, `${path} should force revalidation`);
  }
});
