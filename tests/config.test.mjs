// Guards event.config.js and the config-driven parts of index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(readFileSync(join(ROOT, 'event.config.js'), 'utf8'), sandbox);
const config = sandbox.window.EVENT_CONFIG;

function extractFn(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `expected function ${name}(`);
  let depth = 0, i = html.indexOf('{', start);
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) { i++; break; }
  }
  return html.slice(start, i);
}

test('event.config.js has a name, valid days, and a valid time zone', () => {
  assert.ok(config.name);
  assert.ok(config.days.length > 0);
  for (const d of config.days) assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: config.timeZone }));
});

test('the config loads before any script that reads it', () => {
  const at = html.indexOf('<script src="event.config.js"></script>');
  assert.notEqual(at, -1);
  assert.ok(at < html.indexOf('window.EVENT_CONFIG'));
});

test('dayLabels() derives names and labels from the date, whatever the visitor time zone', () => {
  const dayLabels = new Function(`${extractFn('dayLabels')}\nreturn dayLabels;`)();
  assert.deepEqual(dayLabels('2030-05-15', 'en-US'), { name: 'Wednesday', date: 'May 15, 2030', short: 'Wed May 15' });
  assert.equal(dayLabels('2030-05-15', 'es-CO').name, 'Miércoles', 'day names are capitalized in every locale');
});

test('Analytics stays off unless a measurement ID is configured', () => {
  assert.equal(config.analytics.ga4, '', 'the template must not ship an analytics ID');
  assert.match(html, /if\(!\/\^G-\[A-Z0-9\]\+\$\/\.test\(id\|\|''\)\) return;/);
  assert.match(extractFn('showCookieBar'), /typeof gtag!=='function'/);
});

test('optional links disappear when they are not configured', () => {
  const esc = (s) => String(s);
  const httpUrl = (u) => u;
  const ticket = new Function('CONFIG', 'esc', 'httpUrl', `${extractFn('ticketLink')}\nreturn ticketLink;`);
  assert.equal(ticket({}, esc, httpUrl)(), '');
  assert.match(ticket({ ticketUrl: 'https://t.example' }, esc, httpUrl)(), /href="https:\/\/t\.example"/);
  const guide = new Function('CONFIG', 'esc', 'imgUrl', `${extractFn('guideLink')}\nreturn guideLink;`);
  assert.equal(guide({}, esc, httpUrl)(), '');
});

test('filter chips carry the type in a data attribute, so apostrophes are safe', () => {
  assert.ok(html.includes('data-type="${esc(t)}" onclick="setType(this.dataset.type)"'));
});

test('the event slug keeps accented letters as plain ASCII', () => {
  const line = html.match(/const EVENT_SLUG = [^\n]*\n/)[0];
  const slug = new Function('EVENT_NAME', `${line}\nreturn EVENT_SLUG;`);
  assert.equal(slug("Foro de Medios d'Aquí"), 'foro-de-medios-d-aqui');
  assert.equal(slug('会議'), 'event');
});
