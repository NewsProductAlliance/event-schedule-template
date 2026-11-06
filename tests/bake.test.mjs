// Zero-dependency tests for the bake script (scripts/bake-data.mjs).
// Importing the module does NOT hit the network or run the CLI (the direct-run
// guard is false under the test runner); fetch is injected as a stub.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toRecordShape, fetchTable, bake, TABLES, FIELDS, VIEW, pickFields,
  attachmentExt, localImageName, collectAttachments, localizeImages, IMAGE_DIR,
  magickArgs, sipsArgs, detectImageTool, compressImage,
} from '../scripts/bake-data.mjs';
import { writeFileSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// A stub `fetch` that serves pre-canned pages per table and records its calls.
function stubFetch(pagesByTable) {
  const calls = [];
  const cursor = {};
  const impl = async (url, opts) => {
    calls.push({ url, opts });
    const table = decodeURIComponent(new URL(url).pathname.split('/').pop());
    const i = cursor[table] ?? 0;
    cursor[table] = i + 1;
    const page = pagesByTable[table][i];
    return { ok: true, status: 200, json: async () => page, text: async () => '' };
  };
  impl.calls = calls;
  return impl;
}

test('toRecordShape keeps id + allowlisted fields and drops createdTime', () => {
  const out = toRecordShape([
    { id: 'r1', createdTime: '2020', fields: { Name: 'A', Secret: 'x' } },
    { id: 'r2' }, // missing fields -> {}
  ], ['Name']);
  assert.deepEqual(out, [
    { id: 'r1', fields: { Name: 'A' } }, // Secret dropped
    { id: 'r2', fields: {} },
  ]);
});

test('pickFields keeps only allowlisted fields (case-insensitive)', () => {
  const out = pickFields({ Name: 'A', 'Session Proposals': 'INTERNAL', bio: 'b' }, ['name', 'Bio']);
  assert.deepEqual(out, { Name: 'A', bio: 'b' });
});

test('bake drops fields outside the allowlist (e.g. Session Proposals)', async () => {
  const fetchImpl = stubFetch({
    'Speakers': [{ records: [{ id: 's1', fields: { Name: 'A', Bio: 'hi', 'Session Proposals': 'INTERNAL' } }] }],
    'Schedule': [{ records: [{ id: 'c1', fields: { Title: 'T', InternalNote: 'x' } }] }],
  });
  const data = await bake({ token: 'tok', fetchImpl });
  assert.deepEqual(data['Speakers'][0].fields, { Name: 'A', Bio: 'hi' });
  assert.deepEqual(data['Schedule'][0].fields, { Title: 'T' });
});

test('fetchTable follows Airtable pagination via offset', async () => {
  const fetchImpl = stubFetch({
    'Speakers': [
      { records: [{ id: 'a' }, { id: 'b' }], offset: 'pg2' },
      { records: [{ id: 'c' }] }, // no offset -> last page
    ],
  });
  const recs = await fetchTable('Speakers', { token: 'tok', fetchImpl });
  assert.deepEqual(recs.map(r => r.id), ['a', 'b', 'c']);
  assert.equal(fetchImpl.calls.length, 2);
  // token goes in the Authorization header; pageSize is 100
  assert.equal(fetchImpl.calls[0].opts.headers.Authorization, 'Bearer tok');
  assert.match(fetchImpl.calls[0].url, /pageSize=100/);
  assert.match(fetchImpl.calls[1].url, /offset=pg2/);
});

test('fetchTable requests an explicit Airtable view', async () => {
  // Without ?view=… Airtable picks a view itself, whose filter differs from the
  // one the team maintains (that mismatch published a removed speaker).
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ records: [] }) };
  };
  await fetchTable('Speakers', { token: 'tok', fetchImpl });
  assert.match(urls[0], /[?&]view=Grid\+view(&|$)/);
  assert.equal(VIEW, 'Grid view');
});

test('fetchTable throws with status + table name on a non-OK response', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, text: async () => 'Unauthorized' });
  await assert.rejects(
    () => fetchTable('Schedule', { token: 'bad', fetchImpl }),
    /401.*Schedule/,
  );
});

test('bake builds a keyed object of shaped records for every table', async () => {
  const fetchImpl = stubFetch({
    'Speakers': [{ records: [{ id: 's1', createdTime: 'x', fields: { Name: 'A' } }] }],
    'Schedule': [{ records: [{ id: 'c1', fields: { Title: 'T' } }] }],
  });
  const data = await bake({ token: 'tok', fetchImpl });
  assert.deepEqual(Object.keys(data).sort(), ['Schedule', 'Speakers']);
  assert.deepEqual(data['Speakers'], [{ id: 's1', fields: { Name: 'A' } }]);
  assert.deepEqual(data['Schedule'], [{ id: 'c1', fields: { Title: 'T' } }]);
});

// ── image self-hosting ───────────────────────────────────────────────────────
test('attachmentExt derives a safe extension from filename or type', () => {
  assert.equal(attachmentExt({ filename: 'jane-doe.jpeg' }), 'jpeg');
  assert.equal(attachmentExt({ type: 'image/png' }), 'png');
  assert.equal(attachmentExt({ filename: 'no-extension' }), 'img'); // fallback
});

test('localImageName keys on the stable attachment id', () => {
  assert.equal(localImageName({ id: 'attABC', filename: 'x.jpg' }), 'attABC.jpg');
});

test('collectAttachments finds attachment objects across records', () => {
  const data = {
    'Speakers': [
      { id: 'r1', fields: { Headshot: [{ id: 'att1', url: 'https://x/1' }], Name: 'A' } },
      { id: 'r2', fields: { Name: 'B' } }, // no attachment
    ],
  };
  const atts = collectAttachments(data);
  assert.deepEqual(atts.map(a => a.id), ['att1']);
});

test('localizeImages downloads only new images and rewrites urls to local paths', async () => {
  const data = {
    'Speakers': [
      { id: 'r1', fields: { Headshot: [{ id: 'attNEW', url: 'https://x/new', filename: 'a.jpg', width: 6000, height: 4000, size: 1895966, thumbnails: { small: { url: 'https://x/t' } } }] } },
      { id: 'r2', fields: { Headshot: [{ id: 'attOLD', url: 'https://x/old', filename: 'b.png' }] } },
    ],
  };
  const written = [];
  const fetched = [];
  const result = await localizeImages(data, {
    listDir: () => ['attOLD.png'],                 // attOLD already on disk -> reused
    ensureDir: () => {},
    writeFile: (p) => written.push(p),
    fetchImpl: async (u) => { fetched.push(u); return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }; },
  });
  assert.deepEqual(result, { downloaded: 1, reused: 1 });
  assert.deepEqual(fetched, ['https://x/new']);    // only the new one downloaded
  assert.deepEqual(written, [`${IMAGE_DIR}/attNEW.jpg`]);
  // both urls rewritten to local same-origin paths; volatile thumbnails dropped
  assert.equal(data['Speakers'][0].fields.Headshot[0].url, `${IMAGE_DIR}/attNEW.jpg`);
  assert.equal(data['Speakers'][1].fields.Headshot[0].url, `${IMAGE_DIR}/attOLD.png`);
  const att = data['Speakers'][0].fields.Headshot[0];
  // thumbnails + the now-stale (post-resize) width/height/size are stripped
  for (const k of ['thumbnails', 'width', 'height', 'size']) assert.ok(!(k in att), `${k} should be stripped`);
});

// ── image compression ────────────────────────────────────────────────────────
test('magickArgs builds a shrink-only resize + quality pipe argv', () => {
  const a = magickArgs('jpeg', { maxDim: 480, quality: 80 });
  assert.equal(a[0], '-');                                       // read from stdin
  assert.equal(a[a.length - 1], 'jpeg:-');                       // same-format stdout
  assert.equal(a[a.indexOf('-resize') + 1], '480x480>');         // '>' = shrink only
  assert.equal(a[a.indexOf('-quality') + 1], '80');
  assert.ok(a.includes('-strip'));
});

test('sipsArgs builds a resize + quality argv writing to --out', () => {
  assert.deepEqual(
    sipsArgs('/in.jpg', '/out.jpg', { maxDim: 480, quality: 80 }),
    ['-Z', '480', '-s', 'formatOptions', '80', '/in.jpg', '--out', '/out.jpg'],
  );
});

test('detectImageTool returns the first available tool, else null', () => {
  const onlyWorks = (name) => (bin) => ({ error: bin === name ? undefined : new Error('nope'), status: bin === name ? 0 : 1 });
  assert.equal(detectImageTool(onlyWorks('magick')), 'magick');
  assert.equal(detectImageTool(onlyWorks('convert')), 'convert');
  assert.equal(detectImageTool(onlyWorks('sips')), 'sips');
  assert.equal(detectImageTool(() => ({ error: new Error('not found'), status: 127 })), null);
});

test('compressImage (magick) pipes through stdin/stdout and keeps the smaller buffer', () => {
  const original = Buffer.alloc(1000, 1);
  const smaller = Buffer.from('tiny-jpeg');
  let seen;
  const run = (bin, args, opts) => { seen = { bin, args, input: opts.input }; return { status: 0, stdout: smaller }; };
  const out = compressImage(original, 'jpeg', { tool: 'magick', run });
  assert.deepEqual(out, smaller);
  assert.equal(seen.bin, 'magick');
  assert.equal(seen.input, original);            // original piped to stdin
  assert.ok(seen.args.includes('jpeg:-'));       // same-format stdout
});

test('compressImage (sips) round-trips through temp files and returns the smaller buffer', () => {
  const original = Buffer.alloc(1000, 1);
  const smaller = Buffer.from('tiny');
  const run = (bin, args) => {                    // emulate sips writing the --out file
    writeFileSync(args[args.indexOf('--out') + 1], smaller);
    return { status: 0 };
  };
  const out = compressImage(original, 'jpeg', { tool: 'sips', run, pid: 'test' });
  assert.deepEqual(out, smaller);
});

test('compressImage keeps the original when the result is not smaller', () => {
  const original = Buffer.from('small');
  const run = () => ({ status: 0, stdout: Buffer.alloc(9999, 2) });
  assert.equal(compressImage(original, 'jpeg', { tool: 'magick', run }), original);
});

test('compressImage never throws — returns the original with no tool or on error', () => {
  const buf = Buffer.from('x');
  assert.equal(compressImage(buf, 'jpeg', { tool: null }), buf);
  assert.equal(compressImage(buf, 'jpeg', { tool: 'magick', run: () => ({ status: 1, stdout: null }) }), buf);
  assert.equal(compressImage(buf, 'jpeg', { tool: 'sips', run: () => { throw new Error('boom'); } }), buf);
});

test('localizeImages runs new downloads through the compressor before writing', async () => {
  const data = { 'Speakers': [{ id: 'r1', fields: { Headshot: [{ id: 'attNEW', url: 'https://x/n', filename: 'a.jpg' }] } }] };
  const written = [];
  await localizeImages(data, {
    listDir: () => [],
    ensureDir: () => {},
    writeFile: (p, buf) => written.push({ p, buf }),
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5, 6]).buffer }),
    compress: (buf, ext) => Buffer.from(`compressed:${ext}:${buf.length}`),
  });
  assert.equal(written.length, 1);
  assert.equal(written[0].buf.toString(), 'compressed:jpg:6');   // compress got (buffer, ext); its output was written
});

// The committed data.json must match the contract index.html relies on.
test('committed data.json has the expected shape', () => {
  const path = join(ROOT, 'data.json');
  assert.ok(existsSync(path), 'data.json should be committed so the page renders');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  for (const table of TABLES) {
    assert.ok(Array.isArray(data[table]), `data.json should have an array for "${table}"`);
    const allow = new Set(FIELDS[table].map((f) => f.toLowerCase()));
    for (const rec of data[table]) {
      assert.ok(typeof rec.id === 'string', 'each record needs a string id');
      assert.ok(rec.fields && typeof rec.fields === 'object', 'each record needs a fields object');
      for (const k of Object.keys(rec.fields)) {
        assert.ok(allow.has(k.trim().toLowerCase()), `data.json exposes non-allowlisted field "${k}" in ${table}`);
      }
    }
  }
  // Attachment URLs must be self-hosted local paths, never expiring Airtable URLs.
  for (const att of collectAttachments(data)) {
    assert.ok(
      att.url.startsWith(`${IMAGE_DIR}/`),
      `attachment url should be a local path, got: ${att.url}`,
    );
  }
});
