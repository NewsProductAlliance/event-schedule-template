// Fetches the Airtable tables and writes data.json, so the page can read a
// static same-origin file instead of calling Airtable directly (no token in the
// page, no per-visitor API load, no 5-req/sec ceiling).
//
// It also self-hosts attachment images (speaker headshots): Airtable's
// attachment URLs are temporary (they carry an expiry), so baking the raw URL
// would leave broken photos within a day. Instead we download each image into
// assets/headshots/ — keyed by Airtable's stable attachment id, so only NEW or
// CHANGED images are fetched — and rewrite the record to point at the local
// same-origin path. data.json then changes only when the underlying data does.
//
// Token comes from the AIRTABLE_TOKEN env var — a GitHub Actions secret in CI;
// never hard-code it. Locally:
//
//   AIRTABLE_BASE_ID=app... AIRTABLE_TOKEN=pat... node scripts/bake-data.mjs

import { writeFileSync, mkdirSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BASE = process.env.AIRTABLE_BASE_ID || '';
export const TABLES = ['Speakers', 'Schedule'];
export const IMAGE_DIR = 'assets/headshots';

// Allowlist of fields baked into data.json, per table. data.json is exactly what
// the public site serves, so this is the exposure boundary: anything NOT listed
// here (e.g. an internal "Session Proposals" field) never leaves the base.
export const FIELDS = {
  'Speakers': ['Name', 'Role', 'Organization', 'Bio', 'Headshot', 'LinkedIn', 'Last Name only'],
  'Schedule': ['Title', 'Description', 'Format', 'Speaker Form', 'Time', 'Day', 'Room', 'Capacity', 'Recording'],
};

// Keep only allowlisted fields (matched case-insensitively; original key kept so
// the page's getStr() still resolves it).
export function pickFields(fields, allow) {
  const ok = new Set(allow.map((a) => a.trim().toLowerCase()));
  const out = {};
  for (const k of Object.keys(fields || {})) {
    if (ok.has(k.trim().toLowerCase())) out[k] = fields[k];
  }
  return out;
}

// Reduce Airtable records to { id, fields }, keeping only allowlisted fields
// (also drops createdTime).
export function toRecordShape(records, allow) {
  return records.map(({ id, fields }) => ({ id, fields: pickFields(fields, allow) }));
}

// The Airtable view each table is read from. Without this Airtable picks a view
// itself, and that view may filter records differently from the one you keep
// up to date, publishing rows you removed or dropping rows you added.
export const VIEW = 'Grid view';

// Fetch every page of a table (Airtable paginates at 100/req via `offset`).
// fetchImpl is injectable so tests can run without network.
export async function fetchTable(tableName, { token, base = BASE, view = VIEW, fetchImpl = fetch } = {}) {
  let all = [];
  let offset = null;
  do {
    const params = new URLSearchParams({ pageSize: '100' });
    if (view) params.set('view', view);
    if (offset) params.set('offset', offset);
    const url = `https://api.airtable.com/v0/${base}/${encodeURIComponent(tableName)}?${params}`;
    const r = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) {
      const body = await r.text();
      throw new Error(`Airtable ${r.status} on "${tableName}": ${body.slice(0, 200)}`);
    }
    const data = await r.json();
    all = all.concat(data.records || []);
    offset = data.offset;
  } while (offset);
  return all;
}

// Build the keyed { tableName: [records] } object for every table.
export async function bake({ token, base = BASE, tables = TABLES, fields = FIELDS, fetchImpl = fetch, log = () => {} } = {}) {
  const out = {};
  for (const t of tables) {
    const allow = fields[t];
    if (!allow) throw new Error(`No field allowlist defined for table "${t}" — refusing to bake every field`);
    const records = await fetchTable(t, { token, base, fetchImpl });
    out[t] = toRecordShape(records, allow);
    log(`${t}: ${out[t].length} records`);
  }
  return out;
}

// A safe file extension for an attachment, from its filename or MIME type.
export function attachmentExt(att) {
  const fromName = String(att.filename || '').split('.').pop();
  if (/^[a-z0-9]{1,5}$/i.test(fromName)) return fromName.toLowerCase();
  const fromType = String(att.type || '').split('/').pop();
  return /^[a-z0-9]{1,5}$/i.test(fromType) ? fromType.toLowerCase() : 'img';
}

// Stable local filename for an attachment (keyed by Airtable's attachment id,
// which only changes when the image itself is replaced).
export function localImageName(att) {
  return `${att.id}.${attachmentExt(att)}`;
}

// Headshots render small (the largest is the 140px profile photo → ~420px at
// 3x retina), so we cap the long edge and recompress. A ~2MB original drops to
// tens of KB with no visible loss at display size.
export const IMAGE_MAX_DIM = 480;
export const IMAGE_QUALITY = 80;

// ImageMagick argv: resize (shrink-only, keep aspect) + recompress, reading from
// stdin and writing the same format to stdout. Pure, so it's unit-testable.
export function magickArgs(ext, { maxDim = IMAGE_MAX_DIM, quality = IMAGE_QUALITY } = {}) {
  return ['-', '-auto-orient', '-strip', '-resize', `${maxDim}x${maxDim}>`,
          '-quality', String(quality), `${ext}:-`];
}

// sips argv (macOS, file-based): resize the long edge and recompress to --out.
// Pure.
export function sipsArgs(inPath, outPath, { maxDim = IMAGE_MAX_DIM, quality = IMAGE_QUALITY } = {}) {
  return ['-Z', String(maxDim), '-s', 'formatOptions', String(quality), inPath, '--out', outPath];
}

// Pick an available resize tool: ImageMagick (CI runners) or sips (macOS).
// Returns 'magick' | 'convert' | 'sips' | null. run injectable for tests.
export function detectImageTool(run = spawnSync) {
  for (const [bin, probe] of [['magick', ['-version']], ['convert', ['-version']], ['sips', ['--version']]]) {
    const r = run(bin, probe, { stdio: 'ignore' });
    if (r && !r.error && r.status === 0) return bin;
  }
  return null;
}

// Resize+recompress one image buffer with the given tool. Returns the SMALLER of
// {result, original}; returns the original untouched if there's no tool or it
// errors — image optimization must never break the bake. run/tmp injectable.
export function compressImage(buf, ext, {
  tool = null,
  run = spawnSync,
  log = () => {},
  tmp = (name) => join(tmpdir(), name),
  pid = process.pid,
  ...opts
} = {}) {
  if (!tool) return buf;
  try {
    let out;
    if (tool === 'sips') {
      const inP = tmp(`bake-${pid}-in.${ext}`), outP = tmp(`bake-${pid}-out.${ext}`);
      writeFileSync(inP, buf);
      const r = run('sips', sipsArgs(inP, outP, opts), { stdio: 'ignore' });
      if (r.error || r.status !== 0) throw r.error || new Error(`sips exited ${r.status}`);
      out = readFileSync(outP);
      rmSync(inP, { force: true }); rmSync(outP, { force: true });
    } else {
      const r = run(tool, magickArgs(ext, opts), { input: buf, maxBuffer: 128 * 1024 * 1024 });
      if (r.error || r.status !== 0 || !r.stdout || !r.stdout.length) throw r.error || new Error(`${tool} exited ${r.status}`);
      out = Buffer.from(r.stdout);
    }
    return out.length && out.length < buf.length ? out : buf;
  } catch (e) {
    log(`compress failed (${tool}): ${e.message}; keeping original`);
    return buf;
  }
}

// Every attachment object (has id + url) across all records, by reference so
// callers can rewrite `.url` in place. Pure.
export function collectAttachments(data) {
  const out = [];
  for (const table of Object.keys(data)) {
    for (const rec of data[table] || []) {
      const fields = rec.fields || {};
      for (const key of Object.keys(fields)) {
        const v = fields[key];
        if (!Array.isArray(v)) continue;
        for (const item of v) {
          if (item && typeof item === 'object' && item.id && typeof item.url === 'string') out.push(item);
        }
      }
    }
  }
  return out;
}

// Download new/changed attachment images into `dir` and rewrite each url to the
// local same-origin path. fs + fetch ops are injectable for tests.
export async function localizeImages(data, {
  dir = IMAGE_DIR,
  fetchImpl = fetch,
  log = () => {},
  listDir = (d) => (existsSync(d) ? readdirSync(d) : []),
  ensureDir = (d) => mkdirSync(d, { recursive: true }),
  writeFile = (p, buf) => writeFileSync(p, buf),
  compress = (buf) => buf,        // identity by default; CLI passes a real compressor
} = {}) {
  const atts = collectAttachments(data);
  if (!atts.length) return { downloaded: 0, reused: 0 };
  ensureDir(dir);
  const existing = new Set(listDir(dir));
  let downloaded = 0, reused = 0;
  for (const att of atts) {
    const name = localImageName(att);
    if (existing.has(name)) {
      reused++;
    } else {
      const r = await fetchImpl(att.url);
      if (!r.ok) throw new Error(`Image download ${r.status} for ${name}`);
      writeFile(`${dir}/${name}`, compress(Buffer.from(await r.arrayBuffer()), attachmentExt(att)));
      existing.add(name);
      downloaded++;
    }
    att.url = `${dir}/${name}`;     // same-origin relative path
    delete att.thumbnails;          // unused + carry their own expiring URLs (keep data.json stable)
    delete att.width;               // stale once we resize; the page sizes via CSS anyway
    delete att.height;
    delete att.size;
  }
  log(`images: ${downloaded} downloaded, ${reused} reused`);
  return { downloaded, reused };
}

// Run only when invoked directly (not when imported by tests).
// Compare file URLs: a raw path differs from the URL when the folder has a
// space in its name or on Windows, and then the script silently did nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.AIRTABLE_TOKEN;
  const out = process.env.DATA_OUT || 'data.json';
  if (!token) {
    console.error('AIRTABLE_TOKEN is not set. Pass it via env (a GitHub Actions secret in CI).');
    process.exit(1);
  }
  if (!BASE) {
    console.error('AIRTABLE_BASE_ID is not set. Pass it via env (a GitHub Actions variable in CI).');
    process.exit(1);
  }
  try {
    const data = await bake({ token, log: (m) => console.log(m) });
    const tool = detectImageTool();
    console.log(tool ? `optimizing images with ${tool}` : 'no image tool (ImageMagick or sips) — shipping originals');
    await localizeImages(data, {
      log: (m) => console.log(m),
      compress: (buf, ext) => compressImage(buf, ext, { tool, log: (m) => console.log(m) }),
    });
    writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
    console.log(`Wrote ${out}`);
  } catch (err) {
    console.error('Bake failed:', err.message);
    process.exit(1);
  }
}
