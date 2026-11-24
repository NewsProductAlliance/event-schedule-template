// Guards scripts/write-meta.mjs, which copies the title and link preview tags
// from event.config.js into index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadConfig, metaBlock, writeMeta, pageTitle, absoluteUrl, START, END } from '../scripts/write-meta.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const sample = loadConfig(readFileSync(join(ROOT, 'event.config.js'), 'utf8'));

test('index.html has exactly one link-preview block, and every tag sits inside it', () => {
  assert.equal(html.split(START).length, 2);
  assert.equal(html.split(END).length, 2);
  const outside = html.slice(0, html.indexOf(START)) + html.slice(html.indexOf(END));
  assert.doesNotMatch(outside, /<title>|og:|twitter:|name="description"/);
});

test('the template ships with tags that match its own sample config', () => {
  assert.equal(writeMeta(html, sample), html, 'run: node scripts/write-meta.mjs');
});

test('the title follows strings.pageTitle and the description follows share', () => {
  const out = metaBlock({ name: 'Cumbre 2031', strings: { pageTitle: '{event} — Agenda' },
    share: { description: 'La agenda de la Cumbre.' } }, html);
  assert.match(out, /<title>Cumbre 2031 — Agenda<\/title>/);
  assert.match(out, /og:title" content="Cumbre 2031 — Agenda"/);
  assert.match(out, /og:description" content="La agenda de la Cumbre\."/);
  assert.equal(pageTitle({ name: 'Demo' }, html), 'Demo — Sessions & Speakers');
});

test('values are escaped so the config cannot break out of the tags', () => {
  const out = metaBlock({ name: 'A "quoted" <b>name</b> & co', share: { description: '"><script>x</script>' } }, html);
  assert.ok(!out.includes('<script>'));
  assert.ok(!out.includes('<b>'));
  assert.match(out, /A &quot;quoted&quot; &lt;b&gt;name&lt;\/b&gt; &amp; co/);
});

test('url and image become absolute https tags; the image needs a base or a full URL', () => {
  const out = metaBlock({ name: 'Demo', share: { url: 'https://schedule.example.org/', image: 'assets/share.png' } }, html);
  assert.match(out, /og:url" content="https:\/\/schedule\.example\.org\/"/);
  assert.match(out, /og:image" content="https:\/\/schedule\.example\.org\/assets\/share\.png"/);
  assert.match(out, /twitter:card" content="summary_large_image"/);
  const noBase = metaBlock({ name: 'Demo', share: { image: 'assets/share.png' } }, html);
  assert.doesNotMatch(noBase, /og:image|og:url/);
  assert.match(noBase, /twitter:card" content="summary"/);
  assert.equal(absoluteUrl('javascript:alert(1)'), '');
  assert.equal(absoluteUrl('https://cdn.example.org/a.png', 'https://x.example.org'), 'https://cdn.example.org/a.png');
});

test('writeMeta() only touches the marked block and is stable', () => {
  const changed = writeMeta(html, { ...sample, name: 'Other Event' });
  assert.notEqual(changed, html);
  assert.equal(changed.slice(changed.indexOf(END)), html.slice(html.indexOf(END)));
  assert.equal(changed.slice(0, changed.indexOf(START)), html.slice(0, html.indexOf(START)));
  assert.equal(writeMeta(changed, { ...sample, name: 'Other Event' }), changed);
  assert.throws(() => writeMeta('<html></html>', sample), /markers/);
});

test('the script runs from a project folder with a space in its name', () => {
  // The direct-run check compares file URLs. A raw-path comparison silently did
  // nothing when the path had a space or a Windows drive letter.
  const base = mkdtempSync(join(tmpdir(), 'meta-'));
  const dir = join(base, 'with space');
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  for (const f of ['index.html', 'event.config.js']) cpSync(join(ROOT, f), join(dir, f));
  cpSync(join(ROOT, 'scripts', 'write-meta.mjs'), join(dir, 'scripts', 'write-meta.mjs'));
  try {
    const out = execFileSync(process.execPath, ['scripts/write-meta.mjs', '--check'], { cwd: dir, encoding: 'utf8' });
    assert.match(out, /up to date/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
