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

test('formats in the config drive chip colors and card behavior', () => {
  const fmt = new Function('CONFIG', `${html.match(/const FMT_STYLES=[^\n]*\n/)[0]}
${html.match(/const FORMATS=[^\n]*\n/)[0]}
${extractFn('fmtOpt')}
${extractFn('fmtClass')}
${extractFn('fmtGroup')}
${extractFn('fmtDaily')}
return { fmtClass, fmtGroup, fmtDaily };`);
  const { fmtClass, fmtGroup, fmtDaily } = fmt({ formats: {
    'Charla relámpago': { style: 'accent', group: true },
    ' Cowork ': { style: 'muted', daily: true },
    'Odd': { style: 'not-a-style' },
  } });
  assert.equal(fmtClass('Charla relámpago'), 'fmt-accent');
  assert.equal(fmtClass('cowork'), 'fmt-muted');           // trimmed, case-insensitive
  assert.equal(fmtClass('Odd'), '');                       // unknown style: plain chip
  assert.equal(fmtClass('Unlisted'), '');
  assert.equal(fmtClass(''), '');
  assert.equal(fmtGroup('Charla relámpago'), true);
  assert.equal(fmtGroup('Cowork'), false);
  assert.equal(fmtDaily('Cowork'), true);
  assert.equal(fmtDaily(''), false);
  assert.deepEqual(fmt({}).fmtClass('Keynote'), '');       // no formats configured
});

test('every style used in event.config.js formats exists', () => {
  const styles = html.match(/const FMT_STYLES=(\[[^\]]*\])/)[1];
  const known = JSON.parse(styles.replace(/'/g, '"'));
  for (const [name, opt] of Object.entries(config.formats || {})) {
    if (opt.style) assert.ok(known.includes(opt.style), `${name}: unknown style ${opt.style}`);
    assert.ok(html.includes(`.fmt-${opt.style}{`) || !opt.style, `no CSS for fmt-${opt.style}`);
  }
});

test('no format name is hardcoded in index.html logic', () => {
  for (const name of ['Show & Tell', 'Coworking', 'Keynote']) {
    const code = html.split('\n').filter(l => !/^\s*(\/\/|\/\*)/.test(l)).join('\n');
    assert.ok(!code.includes(`'${name}'`) && !code.includes(`"${name}"`), `${name} is hardcoded`);
  }
});

// ── Interface text and clock format ──────────────────────────────────────────
function i18n(config = {}) {
  const from = html.indexOf('const STRINGS_DEFAULT=');
  const to = html.indexOf('function t(');
  return new Function(`const CONFIG=${JSON.stringify(config)};const LOCALE=CONFIG.locale||'en-US';
${html.slice(from, to)}${extractFn('t')}
${html.match(/const USE_24H =[\s\S]*?\)\(\);\n/)[0]}
${extractFn('timeToMinutes')}
${extractFn('clockLabel')}
${extractFn('endLabel')}
${extractFn('rangeLabel')}
${extractFn('parseTimeRange')}
return { t, clockLabel, rangeLabel, parseTimeRange, STRINGS_DEFAULT };`)();
}

test('t() uses English by default and the config overrides any key', () => {
  const en = i18n();
  assert.equal(en.t('sessions'), 'Sessions');
  assert.equal(en.t('talks', { n: 1 }), '1 talk');
  assert.equal(en.t('talks', { n: 3 }), '3 talks');
  assert.equal(en.t('pageTitle', { event: 'Demo' }), 'Demo — Sessions & Speakers');
  const es = i18n({ locale: 'es-CO', strings: { sessions: 'Sesiones', talks: ['{n} charla', '{n} charlas'] } });
  assert.equal(es.t('sessions'), 'Sesiones');
  assert.equal(es.t('talks', { n: 1 }), '1 charla');
  assert.equal(es.t('talks', { n: 4 }), '4 charlas');
  assert.equal(es.t('speakers'), 'Speakers');                 // not overridden: English
  assert.equal(es.t('comingSoonHint', { format: 'Panel' }), 'Panel sessions will be announced soon — check back shortly.');
  assert.equal(en.t('no-such-key'), 'no-such-key');
});

test('times accept 24-hour input and show in the configured style', () => {
  const en = i18n();
  assert.deepEqual(en.parseTimeRange('09:00 - 10:15'), { time: '9:00', ampm: 'AM', end: '10:15 AM' });
  assert.deepEqual(en.parseTimeRange('14:30–16:00'), { time: '2:30', ampm: 'PM', end: '4:00 PM' });
  assert.deepEqual(en.parseTimeRange('12:00 - 13:30'), { time: '12:00', ampm: 'PM', end: '1:30 PM' });
  assert.deepEqual(en.parseTimeRange('00:30'), { time: '12:30', ampm: 'AM', end: '' });
  assert.deepEqual(en.parseTimeRange('09:00 AM - 10:15 AM'), { time: '9:00', ampm: 'AM', end: '10:15 AM' });
  assert.equal(en.parseTimeRange('25:00 - 26:00'), null);
  assert.equal(en.rangeLabel('2:30', 'PM', '4:00 PM'), '2:30 PM – 4:00 PM');   // en-US: 12-hour
  const h24 = i18n({ timeFormat: '24h' });
  assert.equal(h24.rangeLabel('2:30', 'PM', '4:00 PM'), '14:30 – 16:00');
  assert.equal(h24.clockLabel('12:15', 'AM'), '00:15');
  assert.equal(i18n({ locale: 'de-DE' }).clockLabel('9:05', 'PM'), '21:05');  // follows the locale
  assert.equal(i18n({ locale: 'de-DE', timeFormat: '12h' }).clockLabel('9:05', 'PM'), '9:05 PM');
});

test('interface text is not hardcoded outside STRINGS_DEFAULT', () => {
  const defaults = html.slice(html.indexOf('const STRINGS_DEFAULT='), html.indexOf('const STRINGS='));
  const rest = html.replace(defaults, '');
  for (const text of ['Back to sessions', 'No sessions found', 'Add to calendar', 'Quick links', 'My saved',
    'Loading the latest schedule', 'This session will be recorded', 'Clear filter', 'Day TBD']) {
    assert.ok(!rest.includes(text), `"${text}" is hardcoded; use t()`);
  }
});

test('an invalid timeZone in the config logs a warning instead of failing silently', () => {
  const src = html.slice(html.indexOf('const TIME_ZONE ='), html.indexOf('\n', html.indexOf('catch(e){ console.warn(`event.config.js: timeZone')) + 1);
  const run = (tz) => {
    const warnings = [];
    new Function('CONFIG', 'console', src)({ timeZone: tz }, { warn: (m) => warnings.push(m) });
    return warnings;
  };
  assert.equal(run('America/New_York').length, 0);
  assert.equal(run('Europe/Madrid').length, 0);
  const bad = run('Not/AZone');
  assert.equal(bad.length, 1);
  assert.match(bad[0], /Not\/AZone/);
  assert.match(bad[0], /UTC/);
});
