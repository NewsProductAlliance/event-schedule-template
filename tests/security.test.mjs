// Zero-dependency security tests (Node's built-in test runner — no npm install).
//
// All app logic lives in index.html, so rather than duplicate the helpers here
// (which would drift), we read index.html and:
//   1. extract esc() / httpUrl() and exercise them as real functions,
//   2. make static assertions about the rendered markup (CSP, escaped sinks,
//      no leaked token), and
//   3. compile the inline <script> to catch syntax errors.
//
// Run with:  node --test tests/   (or: npm test)

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

// Pull a top-level `function NAME(...) { ... }` out of index.html by matching
// braces from the function body's opening `{`. Relies on the (true) fact that
// esc()/httpUrl() have balanced braces and none hidden inside string literals.
function extractFn(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `expected to find function ${name}( in index.html`);
  let depth = 0;
  let i = html.indexOf('{', start);
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) { i++; break; }
  }
  return html.slice(start, i);
}

// Interface text and clock helpers, for tests of functions that call t() or clockLabel().
function i18nSrc(config = {}) {
  const from = html.indexOf('const STRINGS_DEFAULT=');
  const to = html.indexOf('function t(');
  return `const CONFIG=${JSON.stringify(config)};const LOCALE=CONFIG.locale||'en-US';\n`
    + html.slice(from, to) + extractFn('t') + '\n'
    + html.match(/const USE_24H =[\s\S]*?\)\(\);\n/)[0]
    + extractFn('timeToMinutes') + '\n' + extractFn('clockLabel') + '\n' + extractFn('endLabel') + '\n' + extractFn('rangeLabel') + '\n';
}

const { esc, httpUrl } = new Function(
  `${extractFn('esc')}\n${extractFn('httpUrl')}\nreturn { esc, httpUrl };`
)();

// descHTML depends on esc + httpUrl, so pull all three.
const descHTML = new Function(
  `${extractFn('esc')}\n${extractFn('httpUrl')}\n${extractFn('prettyUrl')}\n${extractFn('descHTML')}\nreturn descHTML;`
)();
const prettyUrl = new Function(`${extractFn('prettyUrl')}\nreturn prettyUrl;`)();
const sessionSlug = new Function(`${extractFn('slugify')}\n${extractFn('sessionSlug')}\nreturn sessionSlug;`)();
const parseDay = new Function(`${extractFn('parseDay')}\nreturn parseDay;`)();
const parseTimeRange = new Function(`${extractFn('parseTimeRange')}\nreturn parseTimeRange;`)();

// sortName depends on lastName, so pull both.
const sortName = new Function(
  `${extractFn('lastName')}\n${extractFn('sortName')}\nreturn sortName;`
)();

// readLS reads `localStorage`, so build it with an injected stub.
const makeReadLS = (localStorage) =>
  new Function('localStorage', `${extractFn('readLS')}\nreturn readLS;`)(localStorage);

function stubStorage(initial = {}) {
  const store = { ...initial };
  return {
    removed: [],
    getItem(k) { return k in store ? store[k] : null; },
    removeItem(k) { delete store[k]; this.removed.push(k); },
  };
}

// ── esc() ──────────────────────────────────────────────────────────────────
test('esc() escapes all five HTML-significant characters', () => {
  assert.equal(esc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
});

test('esc() neutralizes a stored-XSS payload', () => {
  const out = esc('<img src=x onerror=alert(1)>');
  assert.equal(out, '&lt;img src=x onerror=alert(1)&gt;');
  assert.ok(!out.includes('<') && !out.includes('>'));
});

test('esc() coerces null / undefined / numbers to safe strings', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

// ── httpUrl() ───────────────────────────────────────────────────────────────
test('httpUrl() allows http(s) URLs', () => {
  assert.ok(httpUrl('https://example.com/a').startsWith('https://example.com/a'));
  assert.ok(httpUrl('http://example.com').startsWith('http://example.com'));
});

test('httpUrl() rejects dangerous / non-http(s) schemes', () => {
  assert.equal(httpUrl('javascript:alert(1)'), '');
  assert.equal(httpUrl('data:text/html,xxx'), '');
  assert.equal(httpUrl('vbscript:msgbox(1)'), '');
  assert.equal(httpUrl(''), '');
  assert.equal(httpUrl(null), '');
});

test('httpUrl(u, true) prepends https:// to scheme-less input', () => {
  assert.ok(httpUrl('linkedin.com/in/foo', true).startsWith('https://linkedin.com/in/foo'));
});

test('httpUrl() without assumeHttps rejects scheme-less input', () => {
  assert.equal(httpUrl('linkedin.com/in/foo'), '');
});

test('httpUrl(u, true) still rejects a javascript: payload', () => {
  assert.equal(httpUrl('javascript:alert(1)', true), '');
});

// ── descHTML() (session description links) ───────────────────────────────────
test('descHTML() turns a bare http(s) URL into a safe link (scheme hidden in the text)', () => {
  const out = descHTML('More info: https://example.org/');
  // href keeps the full URL; the visible text drops the scheme + trailing slash.
  assert.ok(out.includes('<a href="https://example.org/" target="_blank" rel="noopener noreferrer">example.org</a>'), out);
});

test('prettyUrl() strips the scheme and trailing slash but keeps the path/query', () => {
  assert.equal(prettyUrl('https://example.com'), 'example.com');
  assert.equal(prettyUrl('https://example.com/'), 'example.com');
  assert.equal(prettyUrl('http://example.com/path/'), 'example.com/path');
  assert.equal(prettyUrl('https://example.com/b?x=1'), 'example.com/b?x=1');
});

test('parseDay() resolves weekday names, dates, and day numbers from the configured days', () => {
  const DAY_META = [
    { day: 1, ymd: '2030-05-14', name: 'Tuesday' },
    { day: 2, ymd: '2030-05-15', name: 'Wednesday' },
    { day: 3, ymd: '2030-05-21', name: 'Tuesday' },
  ];
  const make = (locale) => new Function('DAY_META', 'LOCALE', `${extractFn('dayLabels')}\n${extractFn('parseDay')}
return parseDay;`)(DAY_META, locale);
  const parse = make('en-US');
  assert.equal(parse('Tuesday'), 1);
  assert.equal(parse('Wednesday'), 2);
  assert.equal(parse('2030-05-21'), 3, 'an exact date beats a repeated weekday');
  assert.equal(parse('2'), 2);
  assert.equal(parse('Friday'), 0);
  assert.equal(parse(''), 0);
  // With a Spanish locale, Spanish weekdays work and English ones still do.
  const es = make('es-CO');
  assert.equal(es('Miércoles'), 2);
  assert.equal(es('miercoles'), 2);
  assert.equal(es('Wednesday'), 2);
  assert.equal(es('2030-05-21'), 3);
});

test('parseTimeRange() parses a 12-hour range', () => {
  assert.deepEqual(parseTimeRange('09:00 AM - 10:15 AM'), { time: '9:00', ampm: 'AM', end: '10:15 AM' });
  assert.deepEqual(parseTimeRange('05:30 PM - 06:00 PM'), { time: '5:30', ampm: 'PM', end: '6:00 PM' });
  assert.deepEqual(parseTimeRange('01:00 PM'), { time: '1:00', ampm: 'PM', end: '' });  // single time, no range
  assert.equal(parseTimeRange('not a time'), null);
});

test('sessionSlug() uses the title slug, falling back to the record id', () => {
  assert.equal(
    sessionSlug({ id: 'rec1', title: 'Audience Relationships and Content Ownership in the Age of AI' }),
    'audience-relationships-and-content-ownership-in-the-age-of-ai',
  );
  assert.equal(sessionSlug({ id: 'recABC', title: '' }), 'recABC');
});

test('descHTML() escapes an XSS payload and never emits a tag', () => {
  const out = descHTML('<img src=x onerror=alert(1)>');
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
});

test('descHTML() never links non-http(s) schemes', () => {
  assert.ok(!descHTML('javascript:alert(1)').includes('<a '));
  assert.ok(!descHTML('data:text/html,x').includes('<a '));
});

test('descHTML() renders a markdown [label](url) as a link on the label', () => {
  const out = descHTML('Hi. [RSVP to save your spot\\!](https://example.com/events/reception/) Thanks');
  assert.equal(out, '<p>Hi. <a href="https://example.com/events/reception/" target="_blank" rel="noopener noreferrer">RSVP to save your spot!</a> Thanks</p>');
});

test('descHTML() escapes markdown link labels and refuses unsafe schemes', () => {
  const xss = descHTML('[<img src=x onerror=alert(1)>](https://ok.test/)');
  assert.ok(!xss.includes('<img') && xss.includes('&lt;img'));
  const js = descHTML('[click](javascript:alert(1))');
  assert.ok(!js.includes('<a '));
});

test('descHTML() preserves line breaks as separate paragraphs', () => {
  assert.equal(descHTML('line one\nline two'), '<p>line one</p><p>line two</p>');
});

test('descHTML() renders single and double line breaks identically (consistent spacing)', () => {
  assert.equal(descHTML('a\nb'), descHTML('a\n\nb'));
  assert.equal(descHTML('a\n\n\nb'), '<p>a</p><p>b</p>');
});

test('speaker bios render through descHTML (escaped + https links)', () => {
  // Bios are untrusted; routing them through descHTML both escapes them and
  // linkifies https:// URLs (consistent with session descriptions).
  assert.ok(html.includes('descHTML(p.b)'), 'bio should be rendered via descHTML');
});

// ── Speaker alpha sort (Last Name override) ──────────────────────────────────
test('sortName() uses the Last Name override for compound surnames', () => {
  assert.equal(sortName({ n: 'Teresa Mondria Terol', ln: 'Mondria Terol' }), 'Mondria Terol');
  assert.equal(sortName({ n: 'Teresa Mondria Terol', ln: 'Mondria Terol' })[0], 'M');
});

test('sortName() falls back to the last word when no override is set', () => {
  assert.equal(sortName({ n: 'Becca Aaronson' }), 'Aaronson');
  assert.equal(sortName({ n: 'Becca Aaronson', ln: '' }), 'Aaronson');
  assert.equal(sortName({ n: 'Becca Aaronson', ln: '   ' }), 'Aaronson');
});

// ── Session search scope ─────────────────────────────────────────────────────
test('session search matches title + speaker (not description) and trims the query', () => {
  assert.ok(html.includes('searchQ.toLowerCase().trim()'), 'search query should be trimmed');
  assert.ok(html.includes('s.title.toLowerCase().includes(q)'), 'search should still match the title');
  assert.ok(!/s\.desc\.toLowerCase\(\)\.includes\(q\)/.test(html), 'search must not match the description');
});

// ── Prose link color ─────────────────────────────────────────────────────────
test('prose links (descriptions/bios) use the brand color, not default link blue', () => {
  assert.ok(
    html.includes('.detail-full-desc a,.profile-bio a{color:var(--blue-teal)'),
    'inline links should be styled with --blue-teal',
  );
});

// ── My-saved per-device help note ────────────────────────────────────────────
test('My-saved view shows a per-device help note gated on showSavedOnly', () => {
  assert.ok(html.includes('Saved sessions are stored on this device only'), 'expected the saved help note');
  const i = html.indexOf('const savedNote');
  assert.notEqual(i, -1, 'expected a savedNote variable');
  assert.ok(html.slice(i, i + 60).includes('showSavedOnly'), 'note should be gated on showSavedOnly');
});

// ── My-saved empty state ─────────────────────────────────────────────────────
test('empty "My saved" view shows a saved message, not "Coming soon"', () => {
  assert.ok(html.includes('No saved sessions'), 'expected a saved-specific empty state');
  const i = html.indexOf('if(!f.length){');
  assert.notEqual(i, -1, 'expected the empty-state block');
  const seg = html.slice(i, i + 900);
  assert.ok(seg.includes('if(showSavedOnly)'), 'empty state should branch on showSavedOnly');
  assert.ok(
    seg.indexOf('if(showSavedOnly)') < seg.indexOf("t('comingSoon')"),
    'showSavedOnly must be handled before the "Coming soon" branch',
  );
});

// ── localStorage fail-safe (#2) ──────────────────────────────────────────────
test('readLS() returns the parsed value when JSON is valid', () => {
  const readLS = makeReadLS(stubStorage({ k: '[1,2,3]' }));
  assert.deepEqual(readLS('k', []), [1, 2, 3]);
});

test('readLS() returns the default when the key is missing', () => {
  const readLS = makeReadLS(stubStorage());
  assert.deepEqual(readLS('missing', { a: 1 }), { a: 1 });
});

test('readLS() returns the default on corrupt JSON and drops the bad key', () => {
  const storage = stubStorage({ k: '{not valid json' });
  const readLS = makeReadLS(storage);
  assert.deepEqual(readLS('k', []), []);
  assert.deepEqual(storage.removed, ['k']); // self-heals on next write
});

test('readLS() returns the default when localStorage itself throws', () => {
  const throwing = { getItem() { throw new Error('SecurityError'); }, removeItem() {} };
  const readLS = makeReadLS(throwing);
  assert.deepEqual(readLS('k', {}), {});
});

// ── Content-Security-Policy (#4) ─────────────────────────────────────────────
test('index.html ships a Content-Security-Policy meta tag', () => {
  assert.match(html, /http-equiv="Content-Security-Policy"/);
});

test('CSP locks down the key directives', () => {
  const m = html.match(/Content-Security-Policy"\s+content="([^"]*)"/);
  assert.ok(m, 'CSP meta content attribute should be present');
  const csp = m[1];
  for (const directive of [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'",
    "form-action 'none'", 'script-src', 'style-src', 'img-src',
    'font-src', 'connect-src',
  ]) {
    assert.ok(csp.includes(directive), `CSP should include: ${directive}`);
  }
});

// ── Escaping coverage (#1) ───────────────────────────────────────────────────
test('no untrusted field is interpolated without esc()', () => {
  // Each pattern matches ONLY a bare `${field}` (an esc()-wrapped use reads
  // `${esc(field)}`, so `${` is followed by `esc(` and won't match).
  const unsafeSinks = [
    /\$\{\s*s\.title\s*\}/, /\$\{\s*s\.desc\s*\}/, /\$\{\s*s\.type\s*\}/,
    /\$\{\s*p\.n\s*\}/, /\$\{\s*p\.t\s*\}/, /\$\{\s*p\.o\s*\}/, /\$\{\s*p\.b\s*\}/,
    /\$\{\s*searchQ\s*\}/, /\$\{\s*letter\s*\}/,
  ];
  for (const re of unsafeSinks) {
    assert.ok(!re.test(html), `found an unescaped sink matching ${re}`);
  }
});

test('headshot src and LinkedIn href are validated', () => {
  assert.ok(html.includes('imgUrl(p.p'), 'avatarHTML should validate the headshot URL via imgUrl()');
  assert.ok(html.includes('httpUrl(p.li'), 'LinkedIn href should be validated');
  assert.ok(!/src="\$\{\s*p\.p\s*\}"/.test(html), 'headshot src must not be raw');
});

test('imgUrl() resolves same-origin paths and rejects dangerous schemes', () => {
  const imgUrl = new Function('document', `${extractFn('imgUrl')}\nreturn imgUrl;`)({ baseURI: 'https://site.test/app/' });
  assert.equal(imgUrl('assets/headshots/x.jpg'), 'https://site.test/app/assets/headshots/x.jpg');
  assert.ok(imgUrl('https://cdn.test/y.png').startsWith('https://cdn.test/y.png'));
  assert.equal(imgUrl('javascript:alert(1)'), '');
  assert.equal(imgUrl('data:image/png;base64,xxx'), '');
  assert.equal(imgUrl(''), '');
});

// ── Token hygiene (Golden rule) ──────────────────────────────────────────────
test('no real Airtable token is committed in index.html', () => {
  // Airtable PATs look like: pat<14 chars>.<long secret>. The placeholder
  // ("PASTE_TOKEN_HERE") must not match.
  assert.ok(
    !/pat[A-Za-z0-9]{14}\.[A-Za-z0-9]{20,}/.test(html),
    'index.html appears to contain a real Airtable token',
  );
});

test('config.local.js is gitignored', () => {
  const gitignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  assert.match(gitignore, /^\s*config\.local\.js\s*$/m);
});

// ── Recording indicator ──────────────────────────────────────────────────────
// recState normalizes the Airtable `Recording` field; recLine renders a label
// ONLY for recorded sessions (most aren't, so labelling those is noise).
const { recState, recLine } = new Function(
  `${i18nSrc()}${extractFn('esc')}\n${extractFn('recState')}\n${html.slice(html.indexOf('const REC_SVG='), html.indexOf('// Only the recorded'))}\n${extractFn('recLine')}\nreturn { recState, recLine };`
)();

test('recState() maps the Recording field to yes / no / unset', () => {
  for (const v of ['Yes', ' yes ', 'Recorded', 'true', true]) assert.equal(recState(v), 'yes', String(v));
  for (const v of ['No', 'Not recorded', 'false', false]) assert.equal(recState(v), 'no', String(v));
  for (const v of ['', null, undefined, 'Maybe', 'TBD']) assert.equal(recState(v), '', String(v));
});

test('recLine() labels recorded sessions only', () => {
  const yes = recLine({ rec: 'yes', type: 'Keynote' }, 'session-rec');
  assert.match(yes, /class="session-rec is-rec"/);
  assert.match(yes, /This session will be recorded/);
  assert.match(recLine({ rec: 'yes', type: '' }, 'session-rec'), /will be recorded/);
  for (const rec of ['no', '']) assert.equal(recLine({ rec, type: 'Panel' }, 'session-rec'), '');
});

test('the schedule shows the recording legend when a session is recorded', () => {
  assert.match(html, /S\.some\(s=>s\.rec==='yes'\)\?`<p class="rec-legend">/);
  assert.match(html, /denotes sessions that will be recorded/);
  // the label must not shout louder than the speaker's organization line
  const size = (cls) => Number(html.match(new RegExp(`\\.${cls}\\{[^}]*font-size:\\.(\\d+)rem`))[1]);
  assert.ok(size('session-rec') < size('speaker-org'), 'the label should be smaller than .speaker-org');
});

// ── Speakers directory ───────────────────────────────────────────────────────
test('the speakers directory lists only speakers who have a session', () => {
  // The speakers table also holds people not confirmed for the program; they
  // must not show up in the directory (and the count must match the list).
  const fn = extractFn('renderSpeakersView');
  assert.match(fn, /Object\.keys\(SPEAKERS\)\.filter\(k=>!skip\.has\(k\) && spSessions\[k\]\)/);
  assert.match(fn, /t\('speakerCount',\{n:slugs\.length/);
});

// ── Syntax check ─────────────────────────────────────────────────────────────
test('the inline application script compiles', () => {
  const body = html.split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(
    () => new vm.Script(body),
    'inline <script> should parse without syntax errors',
  );
});

// buildICS: one calendar with a VEVENT per timed session (the "My saved" export).
test('buildICS bundles every timed session into one calendar', () => {
  const buildICS = new Function(
    `${i18nSrc()}const DATES={1:'2030-05-14',2:'2030-05-15',3:'2030-05-16'};const VENUE='V';const EVENT_NAME='Demo';const EVENT_SLUG='demo';const TIME_ZONE='America/New_York';\n` +
    ['venueClock', 'venueToUtc', 'toGCal', 'endToGCal', 'roomLabel', 'calDetails', 'buildICS'].map(extractFn).join('\n') +
    '\nreturn buildICS;'
  )();
  const ics = buildICS([
    { id: 'a', day: 1, time: '9:00', ampm: 'AM', end: '10:15 AM', title: 'Hello, world; ok', room: '101', desc: 'x' },
    { id: 'b', day: 3, time: '1:30', ampm: 'PM', end: '2:30 PM', title: 'Two' },
    { id: 'c', day: 0, time: '', title: 'No time yet' },
  ]);
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-1), 'END:VCALENDAR');
  assert.equal(lines.filter(l => l === 'BEGIN:VEVENT').length, 2, 'untimed sessions are skipped');
  // Venue times (New York, UTC-4 in May) are written as UTC, so any device shows the right hour.
  assert.ok(lines.includes('DTSTART:20300514T130000Z'));
  assert.ok(lines.includes('DTEND:20300514T141500Z'));
  assert.ok(lines.includes('DTSTART:20300516T173000Z'));
  assert.ok(lines.includes('SUMMARY:Hello\\, world\\; ok'), 'text values are ICS-escaped');
  assert.ok(lines.includes('UID:demo-a@event-schedule'));
  assert.ok(!ics.includes('No time yet'));
});

test('"My saved" view offers a download-all .ics button', () => {
  assert.match(html, /function downloadSavedICS\(/);
  assert.match(html, /onclick="downloadSavedICS\(\)"/);
});

// ── Analytics (GA4) ─────────────────────────────────────────────────────────
test('CSP allows the GA4 script and collection endpoints', () => {
  const csp = html.match(/Content-Security-Policy"\s+content="([^"]*)"/)[1];
  assert.match(csp, /script-src[^;]*https:\/\/www\.googletagmanager\.com/);
  assert.match(csp, /connect-src[^;]*https:\/\/\*\.google-analytics\.com/);
  assert.ok(html.includes("'https://www.googletagmanager.com/gtag/js?id='+id"));
});

test('track() never throws, with or without gtag loaded', () => {
  const calls = [];
  const withGtag = new Function('gtag', `${extractFn('track')}\nreturn track;`)((...a) => calls.push(a));
  withGtag('view_session', { session_id: 'x' });
  assert.deepEqual(calls, [['event', 'view_session', { session_id: 'x' }]]);
  const blocked = new Function('gtag', `${extractFn('track')}\nreturn track;`)(undefined);
  assert.doesNotThrow(() => blocked('view_session'));
  const throwing = new Function('gtag', `${extractFn('track')}\nreturn track;`)(() => { throw new Error('x'); });
  assert.doesNotThrow(() => throwing('view_session'));
});

test('key interactions fire analytics events', () => {
  for (const ev of ['view_session', 'view_speaker', 'save_session', 'unsave_session', 'filter_day', 'filter_type', 'search']) {
    assert.ok(html.includes(`'${ev}'`), `expected a '${ev}' event`);
  }
  assert.ok(html.includes("trackCal('${id}','google')") && html.includes("trackCal(id, 'ics')") && html.includes("'ics_all_saved'"));
});

test('GA4 defaults to consent denied until the cookie notice is accepted', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  const consentAt = head.indexOf("gtag('consent','default'");
  assert.ok(consentAt !== -1, 'consent default must be set in <head>');
  assert.ok(consentAt < head.indexOf("gtag('config'"), 'consent default must come before config');
  assert.match(head, /analytics_storage:ok\?'granted':'denied'/);
  assert.match(head, /ad_storage:'denied'/);
  assert.match(html, /function acceptCookies\(/);
  assert.match(html, /gtag\('consent','update',\{analytics_storage:'granted'\}\)/);
  assert.match(html, /\nshowCookieBar\(\);\nloadData\(\);/);
});

test('schedule header shows the venue with a map link', () => {
  const eyebrow = new Function('esc', 'CONFIG', 'EVENT_NAME', 'VENUE_INFO', 'VENUE',
    `${extractFn('eventEyebrow')}
return eventEyebrow;`);
  const out = eyebrow(esc, { dateLabel: '14–16 May' }, 'Demo', { name: 'Hall <A>', city: 'Bogotá' }, '1 Main St')();
  assert.ok(out.includes('query=1%20Main%20St'), 'map link uses the address');
  assert.ok(out.includes('>Hall &lt;A&gt;</a>, Bogotá'), 'venue name is escaped');
  assert.equal(eyebrow(esc, {}, 'Demo', {}, '')(), 'Demo', 'venue and dates are optional');
});

test('roomLine() shows the escaped room on schedule cards and is empty without one', () => {
  const ROOM_SVG = '<svg/>';
  const roomLine = new Function('ROOM_SVG',
    `${i18nSrc()}${extractFn('esc')}\n${extractFn('roomLabel')}\n${extractFn('roomLine')}\nreturn roomLine;`
  )(ROOM_SVG);
  assert.equal(roomLine(''), '');
  assert.equal(roomLine(undefined), '');
  assert.equal(roomLine('313'), '<span class="session-room"><svg/>Room 313</span>');
  assert.equal(roomLine('Lobby', 'block-room'), '<span class="block-room"><svg/>Lobby</span>');
  assert.ok(!roomLine('<img src=x onerror=1>').includes('<img'));
  for (const fn of ['cardHTML', 'groupCardHTML', 'groupedFormatCard', 'blockHTML']) {
    assert.match(extractFn(fn), /roomLine\(/, `${fn} should render the room`);
  }
});

test('cardNote() returns the configured note, ignoring case and spaces', () => {
  const line = html.match(/const CARD_NOTES=[^\n]*\n/);
  assert.ok(line, 'expected CARD_NOTES in index.html');
  const cardNote = new Function('CONFIG', `${line[0]}
${extractFn('cardNote')}
return cardNote;`)({ cardNotes: { 'Lunch Break': 'In the lobby' } });
  assert.equal(cardNote({ title: 'Lunch Break' }), 'In the lobby');
  assert.equal(cardNote({ title: ' lunch break ' }), 'In the lobby');
  assert.equal(cardNote({ title: 'Registration' }), '');
  assert.equal(cardNote({}), '');
  assert.match(extractFn('cardHTML'), /esc\(cardNote\(s\)\)/);
});

test('eventDayFor() picks the event day in the venue time zone, else All days', () => {
  const eventDayFor = new Function(
    `const TIME_ZONE='America/New_York';const DATES={1:'2030-05-14',2:'2030-05-15',3:'2030-05-16'};
${extractFn('venueClock')}
${extractFn('eventDayFor')}
return eventDayFor;`
  )();
  assert.equal(eventDayFor(new Date('2030-05-14T15:00:00-04:00')), '1');
  assert.equal(eventDayFor(new Date('2030-05-15T09:00:00-04:00')), '2');
  assert.equal(eventDayFor(new Date('2030-05-16T23:30:00-04:00')), '3');
  // 11:30 PM Wednesday at the venue is already Thursday in UTC: must still be Wednesday.
  assert.equal(eventDayFor(new Date('2030-05-16T03:30:00Z')), '2');
  assert.equal(eventDayFor(new Date('2030-05-13T12:00:00-04:00')), 'all');
  assert.equal(eventDayFor(new Date('2030-05-17T12:00:00-04:00')), 'all');
  assert.match(html, /activeDay=eventDayFor\(new Date\(\)\);/);
});

test('slotEnded()/slotLive() fold finished time slots and flag the one happening now', () => {
  const { slotEnded, slotLive, venueClock } = new Function(
    `const TIME_ZONE='America/New_York';\n${extractFn('timeToMinutes')}\n${extractFn('slotEnded')}\n${extractFn('slotLive')}\n${extractFn('venueClock')}\nreturn { slotEnded, slotLive, venueClock };`
  )();
  const at = (h, m) => h * 60 + m;
  // 11:15 AM: Block 1 is over, Block 2 (10:45 – 12:00) is live.
  assert.equal(slotEnded('9:00|AM|10:15 AM', at(11, 15)), true);
  assert.equal(slotEnded('10:45|AM|12:00 PM', at(11, 15)), false);
  assert.equal(slotLive('10:45|AM|12:00 PM', at(11, 15)), true);
  assert.equal(slotLive('1:30|PM|2:30 PM', at(11, 15)), false);
  // A slot ends exactly at its end time; one without an end counts as an hour.
  assert.equal(slotEnded('10:45|AM|12:00 PM', at(12, 0)), true);
  assert.equal(slotEnded('8:00|AM|', at(8, 59)), false);
  assert.equal(slotEnded('8:00|AM|', at(9, 0)), true);
  assert.equal(slotEnded('||', at(23, 0)), false);
  // The clock is the venue's, not the visitor's.
  assert.deepEqual(venueClock(new Date('2030-05-15T15:15:00Z')), { ymd: '2030-05-15', min: at(11, 15) });
  assert.deepEqual(venueClock(new Date('2030-05-16T03:30:00Z')), { ymd: '2030-05-15', min: at(23, 30) });
  assert.deepEqual(venueClock(new Date('2030-05-15T04:05:00Z')), { ymd: '2030-05-15', min: at(0, 5) });
  // Folding only applies on a single day's view — "All days" and search show everything.
  assert.match(html, /activeDay!=='all' && !searchQ \? groups\.filter/);
});

test('gridLayout() places sessions on a rooms × 15-minute grid', () => {
  const consts = ['GRID_STEP', 'ROOM_ORDER'].map(n => {
    const m = html.match(new RegExp(`const ${n}=[^;]*;`));
    assert.ok(m, `expected ${n} in index.html`);
    return m[0];
  }).join('\n');
  const { gridLayout, gridRooms, minutesLabel } = new Function(
    `${i18nSrc({ rooms: ['Main Hall', '313'] })}${consts}\n${extractFn('gridRooms')}\n${extractFn('gridLayout')}\n${extractFn('minutesLabel')}\nreturn { gridLayout, gridRooms, minutesLabel };`
  )();
  const s = (id, room, time, ampm, end, type = 'Panel') => ({ id, room, time, ampm, end, type, title: id });
  const L = gridLayout([
    s('panel', 'Main Hall', '9:00', 'AM', '10:00 AM'),
    s('ws', '313', '9:00', 'AM', '10:15 AM', 'Masterclass'),
    s('st1', 'Main Hall', '1:30', 'PM', '2:30 PM', 'Show & Tell'),
    s('st2', 'Main Hall', '1:30', 'PM', '2:30 PM', 'Show & Tell'),
    s('lunch', '', '12:00', 'PM', '1:30 PM', ''),
    s('untimed', 'Lobby', '', '', ''),
  ]);
  assert.deepEqual(L.rooms, ['Main Hall', '313', '']);   // known order, no-room last, untimed dropped
  assert.equal(L.startMin, 9 * 60);
  assert.equal(L.endMin, 15 * 60);                               // 2:30 PM rounded up to the hour
  assert.equal(L.rows, 24);
  const ws = L.cells.find(c => c.items[0].id === 'ws');
  assert.deepEqual([ws.col, ws.rowStart, ws.rowEnd], [1, 0, 5]);  // 75 minutes = 5 rows
  const st = L.cells.find(c => c.items[0].id === 'st1');
  assert.equal(st.items.length, 2);                              // same room + time share one cell
  assert.equal(gridLayout([]), null);
  assert.deepEqual(gridRooms([{ room: 'Zeta' }, { room: '' }, { room: 'Lobby' }, { room: '313' }]), ['313', 'Lobby', 'Zeta', '']);
  assert.equal(minutesLabel(0), '12:00 AM');
  assert.equal(minutesLabel(12 * 60 + 30), '12:30 PM');
  assert.equal(minutesLabel(17 * 60 + 45), '5:45 PM');
});

test('grid view is opt-in and remembered per device', () => {
  assert.match(html, /let viewMode = readLS\('event_view', 'list'\)==='grid' \? 'grid' : 'list';/);
  assert.match(extractFn('renderScheduleContent'), /if\(viewMode==='grid'\)\{ el\.innerHTML = savedNote \+ gridDaysHTML\(f\); return; \}/);
  assert.match(extractFn('gridHTML'), /esc\(first\.title\)/);
});

test('coworkSlotIndex() puts the coworking card by the slot when it (next) opens', () => {
  const coworkSlotIndex = new Function(
    `${extractFn('timeToMinutes')}\n${extractFn('coworkSlotIndex')}\nreturn coworkSlotIndex;`
  )();
  const at = (h, m) => h * 60 + m;
  const thu = [{ min: at(9, 0), end: at(12, 0) }, { min: at(13, 30), end: at(18, 0) }];
  const all = ['8:00|AM|11:00 AM', '9:00|AM|10:00 AM', '9:00|AM|10:15 AM', '10:45|AM|12:00 PM', '12:00|PM|1:30 PM', '1:30|PM|2:30 PM', '2:45|PM|4:00 PM'];
  assert.equal(coworkSlotIndex(all, thu, null), 2);              // not today: after the 9 AM slots
  assert.equal(coworkSlotIndex(all, thu, at(10, 0)), 2);         // open now: same place
  // During lunch the morning range is over: sit with the 1:30 PM slot, not under Lunch.
  const afterNoon = ['12:00|PM|1:30 PM', '1:30|PM|2:30 PM', '2:45|PM|4:00 PM'];
  assert.equal(coworkSlotIndex(afterNoon, thu, at(12, 10)), 1);
  assert.equal(coworkSlotIndex(afterNoon, thu, at(18, 30)), 2);  // closed for the day: last
  assert.equal(coworkSlotIndex(['1:30|PM|2:30 PM'], [{ min: at(9, 0), end: at(13, 0) }], at(10, 0)), -1);  // earlier than every slot: top
  assert.equal(coworkSlotIndex([], thu, null), -1);
});

test('venueToUtc() converts venue time to UTC across time zones and DST', () => {
  const make = (tz) => new Function(`const TIME_ZONE='${tz}';\n${extractFn('venueClock')}\n${extractFn('venueToUtc')}\nreturn venueToUtc;`)();
  assert.equal(make('America/New_York')('2030-05-14', 9 * 60), '20300514T130000Z');   // EDT, UTC-4
  assert.equal(make('America/New_York')('2030-01-14', 9 * 60), '20300114T140000Z');   // EST, UTC-5
  assert.equal(make('America/Bogota')('2026-11-17', 18 * 60 + 30), '20261117T233000Z');
  assert.equal(make('Europe/Madrid')('2030-05-14', 0), '20300513T220000Z');           // previous UTC day
  assert.equal(make('Asia/Kolkata')('2030-05-14', 9 * 60), '20300514T033000Z');       // half-hour offset
  assert.equal(make('UTC')('2030-05-14', 9 * 60 + 15), '20300514T091500Z');
});
