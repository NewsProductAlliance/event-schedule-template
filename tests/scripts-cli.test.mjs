// Each script under scripts/ must run when called directly from any folder,
// including one with a space in its name. A raw-path direct-run check made them
// exit 0 without doing anything there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, cpSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function runInSpacedFolder(script, args = []) {
  const base = mkdtempSync(join(tmpdir(), 'cli-'));
  const dir = join(base, 'with space');
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  cpSync(join(ROOT, 'scripts', script), join(dir, 'scripts', script));
  const env = { ...process.env };
  delete env.AIRTABLE_TOKEN; delete env.AIRTABLE_BASE_ID; delete env.BASE_URL;
  try {
    return spawnSync(process.execPath, [join('scripts', script), ...args], { cwd: dir, env, encoding: 'utf8' });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test('bake-data.mjs runs from a folder with a space (and stops without a token)', () => {
  const r = runInSpacedFolder('bake-data.mjs');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /AIRTABLE_TOKEN is not set/);
});

test('loadtest.mjs runs from a folder with a space (and prints usage without a URL)', () => {
  const r = runInSpacedFolder('loadtest.mjs');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Usage: node scripts\/loadtest\.mjs/);
});

test('no script uses a raw-path direct-run check', () => {
  for (const f of readdirSync(join(ROOT, 'scripts')).filter((f) => f.endsWith('.mjs'))) {
    const src = readFileSync(join(ROOT, 'scripts', f), 'utf8');
    assert.doesNotMatch(src, /import\.meta\.url === `file:\/\//, `${f} compares against a raw path; use pathToFileURL`);
  }
});
