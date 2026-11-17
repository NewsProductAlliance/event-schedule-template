// The theme in event.config.js only reaches the page through the CSS variables
// in :root. A brand color written as a literal anywhere else would ignore it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const rootStart = html.indexOf(':root{');
const rootEnd = html.indexOf('}', rootStart);
const outsideRoot = html.slice(0, rootStart) + html.slice(rootEnd);

const DEFAULT_THEME = ['#418a9e', '#436c6f', '#81c0c9', '#dc3b4e', '#474747'];
const DEFAULT_RGB = ['65,138,158', '67,108,111', '129,192,201', '220,59,78', '71,71,71'];

test(':root defines the theme variables', () => {
  assert.ok(rootStart > 0, 'no :root block found');
  for (const v of ['--blue-teal', '--dark-teal', '--sky', '--red', '--charcoal']) {
    assert.ok(html.slice(rootStart, rootEnd).includes(v + ':'), `${v} missing from :root`);
  }
});

test('theme colors are not hardcoded outside :root', () => {
  for (const hex of DEFAULT_THEME) {
    assert.ok(!outsideRoot.toLowerCase().includes(hex), `${hex} is hardcoded; use the CSS variable`);
  }
  for (const rgb of DEFAULT_RGB) {
    assert.ok(!outsideRoot.replace(/\s/g, '').includes(`rgba(${rgb},`), `rgba(${rgb}, …) is hardcoded; use color-mix() with the CSS variable`);
  }
});
