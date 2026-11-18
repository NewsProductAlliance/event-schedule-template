# AGENTS.md

Guidance for coding agents and people working in this repository. Read this
before changing anything. The README is written for event organizers; this file
is written for whoever edits the code.

## What this is

A static schedule site for a conference: one `index.html`, one `data.json`, one
`event.config.js`. No framework, no build step, no backend, no npm packages. The
browser fetches `data.json` and renders it. Everything specific to an event is
in `event.config.js` and `data.json`, never in `index.html`.

Optional: `scripts/bake-data.mjs` writes `data.json` from an Airtable base and
downloads speaker headshots into `assets/headshots/`. Two GitHub Actions
workflows run that script and promote the result from a `staging` branch to
`main`. Nothing in the site depends on Airtable at run time.

## Bootstrap

To get a working copy running from a fresh clone:

```sh
node --test                   # 92 tests, no install, no network
python3 -m http.server 8000   # any static server works
open http://127.0.0.1:8000    # file:// will not work; data.json is fetched
```

To set it up for a new event, in this order:

1. Edit `event.config.js`. Every option has a comment.
2. Replace `assets/logo.svg` and the files in `assets/sponsors/`.
3. Replace `data.json`. Field reference is in the README. Keep record `id`s
   stable; saved sessions and shared links depend on them.
4. Edit the `<title>`, `<meta name="description">`, and the `og:` and `twitter:`
   tags near the top of `index.html`. These cannot read the config because link
   previews do not run JavaScript.
5. Run `node --test` again. `tests/config.test.mjs` checks the config shape.
6. Deploy the folder as-is. Cloudflare Pages and Netlify read `_headers`.

If the event uses Airtable: make a base with tables named `Speakers` and
`Schedule`, with the fields in the README, and keep the default view name
`Grid view` on each table (the bake reads that view by name, see `VIEW` in
`scripts/bake-data.mjs`). Then set `AIRTABLE_BASE_ID` as a repository variable
and `AIRTABLE_TOKEN` as a repository secret, and run the two workflows from the
Actions tab.

## Layout

```
index.html             the whole site: styles, markup, and one <script> block
event.config.js        window.EVENT_CONFIG; the only place event values live
data.json              { Speakers: [...], Schedule: [...] } in Airtable record shape
assets/                logo, sponsor logos, headshots (headshots are baked, not hand-added)
scripts/bake-data.mjs  Airtable -> data.json + headshots (optional)
scripts/loadtest.mjs   simple concurrent-visitor load test against a deployed URL
tests/*.test.mjs       Node built-in test runner; run with `node --test`
.github/workflows/     ci.yml (tests), bake.yml (Airtable -> staging), publish.yml (staging -> main)
_headers               cache rules for hosts that read them
```

Inside `index.html`, the script block starts at `const CONFIG = window.EVENT_CONFIG`.
Rough map, in file order: config constants, state and `localStorage` helpers,
escaping and URL helpers, analytics (`track`), hash routing (`navigate`,
`routeFromHash`), saved sessions, date and time-zone logic (`eventDayFor`,
`slotLive`), branding (`applyBranding`, `renderSponsors`), calendar export
(`googleCalUrl`, `buildICS`), the schedule renderers (`renderScheduleView`,
`cardHTML`, `gridLayout`, `gridHTML`, with format options from `fmtOpt`), the detail and speaker views, and data
loading (`loadBakedData`, `getStr`).

## Rules

These are enforced by the tests where they can be. Do not weaken them.

- **No dependencies.** No npm packages, frameworks, bundlers, or test libraries.
  Node's built-in runner only. Ask before adding anything.
- **Interface text goes through `t()`.** Add new text to `STRINGS_DEFAULT` in
  English and render it with `t('key')`, so events can translate it under
  `strings`. Show times with `clockLabel()`/`rangeLabel()`, never `${time} ${ampm}`.
- **Event values go in `event.config.js`.** If you find a literal event name,
  date, room, color, or URL in `index.html`, move it to the config. The
  exception is the link preview tags in `<head>`.
- **Untrusted data never reaches the DOM raw.** Every value from `data.json` that
  goes into an `innerHTML` string passes through `esc()`. Every URL placed in
  `href` or `src` passes through `httpUrl()` or `imgUrl()`. Every
  `localStorage` read goes through `readLS()`. `tests/security.test.mjs` has a
  regex guard that fails on unescaped interpolation.
- **Content-Security-Policy.** The `<meta http-equiv>` tag in `<head>` lists
  every external origin the page uses. Add a script, font, image host, or API,
  and you must add it there too, or the browser blocks it. Keep comments about
  the CSP's limits out of `index.html`; it ships as-is and view-source shows them.
- **The bake emits only allow-listed fields.** `FIELDS` in `scripts/bake-data.mjs`
  is the exposure boundary. `data.json` is public. Add a field only if it is
  safe to publish. A test fails if `data.json` contains anything else.
- **No secrets in the repo.** The Airtable token is read from the environment
  only. `config.local.js` and `.env` are git-ignored. Before committing, confirm
  `git grep -E "pat[A-Za-z0-9]{14}\."` returns nothing real.
- **No real people in sample data.** Sample speakers, sessions, and logos are
  fictional placeholders. Do not add headshots to the template.
- **Tests stay green and grow with the code.** Change logic, change or add a
  test. The existing tests extract pure functions from `index.html` by name
  (`extractFn` in `tests/config.test.mjs`) and run them in a sandbox; follow that
  pattern. If you rename a function that a test extracts, update the test.

## Working style

- Make changes on a branch and open a pull request. Do not push to `main`,
  except through `publish.yml`, which is the one sanctioned direct write.
- Keep pull requests to one concern. Rationale goes in the PR or commit, not in
  comments inside `index.html`.
- Check the browser console after any change to `index.html`. The tests cannot
  see layout.
- When the README and the code disagree, fix one of them in the same PR.

## Things that look like bugs but are not

- A `Speaker Form` name with no matching `Speakers` record renders nothing for
  that speaker. Names must match exactly.
- `Format` values that are not in `filters` still render; they just have no
  filter chip.
- Entries of a `daily` format (the sample's `Coworking`) fold into one card per
  day, and concurrent same-room entries of a `group` format (the sample's
  `Show & Tell`) fold into one card. Both are set under `formats` in the config.
- `data.json` is a snapshot. It changes only when someone re-bakes or edits it.
- The "happening now" state follows `timeZone` in the config, not the
  visitor's clock.
