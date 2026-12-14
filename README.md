# Event Schedule Template

A fast, mobile-friendly schedule site for conferences and events. Attendees can browse sessions and speakers, filter and search the program, save sessions, and add them to their calendars.

It's a static site with no framework, no build step, and no backend, so it can run on almost any web host, including free tiers.

## Features

- List and Grid views of the program, by day and room
- Speaker directory and profile pages
- Search and filters by session format, with colors and behaviors you set per format
- Saved sessions, stored in each visitor's browser
- Google Calendar links and `.ics` downloads
- "Happening now" behavior based on the venue's time zone, not the visitor's
- Any language: translate the interface text, with dates and 12- or 24-hour times that follow your locale
- Link previews (title, description, image) generated from your config
- Optional sponsors footer, ticket button, and Google Analytics
- Optional Airtable workflow with a review step before content goes live

## Quick start

1. Click **Use this template** on GitHub to create your own copy, then clone it.
2. Start a local server in the project folder:

   ```sh
   python3 -m http.server 8000
   ```

3. Open <http://127.0.0.1:8000>. Opening `index.html` directly won't work, because the page has to fetch `data.json`.

## Make it yours

1. **Edit `event.config.js`.** Set your event name, dates, time zone, venue, session formats, rooms, colors, sponsors, and how the link looks when shared (`share`). Each setting is explained in the file.
2. **Replace `assets/logo.svg`** and the example logos in `assets/sponsors/`.
3. **Add your program to `data.json`**, by hand or from Airtable. See [Adding your program](#adding-your-program).
4. **Publish it.** See [Deploying](#deploying).

## Adding your program

`data.json` has two lists, `Speakers` and `Schedule`. Each record has an `id` and a set of `fields`.

The `id` must be unique and stay the same, because saved sessions and shared links depend on it. Use `rec` followed by at least 14 letters or numbers.

### Speakers

| Field | Required | Notes |
|---|---|---|
| `Name` | Yes | Must match the name used in `Speaker Form` |
| `Role` | No | Job title |
| `Organization` | No | |
| `Bio` | No | |
| `Headshot` | No | A list with one image: `[{ "url": "assets/headshots/name.jpg" }]`. Initials appear if it's empty |
| `LinkedIn` | No | Profile URL |
| `Last Name only` | No | Overrides the name used for alphabetical sorting |

### Schedule

| Field | Required | Notes |
|---|---|---|
| `Title` | Yes | |
| `Day` | Yes | A date (`2030-05-14`), day number (`1`), or weekday name, in English or in your `locale` (`Tuesday`, `martes`) |
| `Time` | Yes | 12-hour (`09:00 AM - 10:15 AM`) or 24-hour (`09:00 - 10:15`). How it's shown follows `timeFormat` |
| `Format` | No | Match a value from `filters` in `event.config.js`. Leave it empty, with no description or speakers, for a slim row such as a break |
| `Room` | No | |
| `Speaker Form` | No | Speaker names, separated by commas |
| `Description` | No | Supports links, written as `[text](https://example.org)` |
| `Capacity` | No | |
| `Recording` | No | `yes` or `no`. Leave it empty to show nothing |

Each `Format` can have a color and a behavior under `formats` in `event.config.js`. Mark a format `daily: true` (the sample uses it for `Coworking`) and all of a day's entries combine into one card that shows their full hours. Mark it `group: true` (the sample uses it for `Show & Tell`) and concurrent talks in the same room collapse into one card.

### Using Airtable

If your team prefers to edit in Airtable, the included script can generate `data.json` and download the headshots:

1. Create a base with two tables named `Speakers` and `Schedule`, using the fields above. Keep each table's default view named `Grid view`: the script reads that view, so its filters decide what gets published. `Headshot` is an attachment field, and `Speaker Form` can be text or a link to `Speakers`.
2. Create a read-only [personal access token](https://airtable.com/create/tokens) limited to that base.
3. Run the script:

   ```sh
   AIRTABLE_BASE_ID=app... AIRTABLE_TOKEN=pat... node scripts/bake-data.mjs
   ```

Only the fields listed above are copied into `data.json`, and that file is public. Add a field to `FIELDS` in `scripts/bake-data.mjs` only if it's safe to publish. Never commit your token.

To update content from GitHub, add `AIRTABLE_TOKEN` as a repository secret and `AIRTABLE_BASE_ID` as a repository variable. Then run these workflows from the **Actions** tab:

1. **Bake → staging** puts the latest content on the `staging` branch for review.
2. **Publish staging → live** copies that reviewed content to `main`.

## Deploying

This site is designed to be served from **Cloudflare Pages**, connected to your GitHub repository. Pages builds `main` as production and every other branch as a preview, and the two Airtable workflows depend on that: **Bake → staging** writes to a `staging` branch so you can review it at a preview URL before **Publish staging → live** copies it to `main`. Any static host works for the site itself, but only a host with branch previews gives you the review step.

### Cloudflare Pages

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages → Connect to Git** and pick your repository.
2. Build settings: framework preset **None**, build command **empty**, build output directory **`/`**. Production branch **`main`**.
3. Save and deploy. Production is at `https://<project>.pages.dev`. Preview deployments are on by default for all other branches, so the staging branch appears at `https://staging.<project>.pages.dev` after the first bake.
4. Add your own domain under **Custom domains**. Cloudflare gives you the CNAME record to create at your DNS provider.
5. Cache rules come from `_headers`: `index.html`, `data.json` and `event.config.js` are revalidated on every load, so a publish shows up without a hard reload, while headshots are cached for a year.

If people outside your team must not see unannounced sessions, put the staging preview behind **Cloudflare Access** (Zero Trust → Access → Applications, self-hosted, matching `staging.<project>.pages.dev`). Production stays public.

**Optional cleanup.** Every bake makes a new staging preview and Cloudflare keeps them all. The publish workflow can delete old ones, keeping the newest five, when you add three settings to the repository: a `CLOUDFLARE_API_TOKEN` secret (a Cloudflare API token with the single permission **Cloudflare Pages: Edit**), and two variables, `CLOUDFLARE_ACCOUNT_ID` (shown in the dashboard URL) and `CLOUDFLARE_PROJECT` (the Pages project name). Without them the step is skipped and the publish still works.

### Other hosts

- **Netlify:** connect the repository with no build command and publish directory `/`. Turn on branch deploys for `staging`. Netlify also reads `_headers`.
- **GitHub Pages:** in **Settings → Pages**, deploy from `main`. The site works, but GitHub Pages does not build other branches, so the staging branch has no preview. You can still run both workflows and review the `staging` branch's `data.json` on GitHub before publishing. `_headers` is ignored.

## Tests

The tests use Node's built-in runner, so there's nothing to install:

```sh
node --test
```

## Language

Day names and dates follow `locale` in `event.config.js`, and times follow `timeFormat` (or the locale). Interface text is English by default; translate any of it under `strings` in `event.config.js`. Session content comes from your data, in whatever language you write it.

<details>
<summary>Spanish <code>strings</code>, ready to paste into <code>event.config.js</code></summary>

```js
  strings: {
    pageTitle: '{event} — Sesiones y ponentes',
    sessions: 'Sesiones', speakers: 'Ponentes', mySaved: 'Mis guardadas',
    allDays: 'Todos los días', all: 'Todas', search: 'Buscar sesiones, ponentes, salas…',
    layout: 'Vista', list: 'Lista', grid: 'Cuadrícula', clearFilter: 'Quitar filtro',
    recordedLegend: 'indica las sesiones que se grabarán', recorded: 'Esta sesión se grabará',
    save: 'Guardar sesión', unsave: 'Quitar de guardadas', saved: 'Sesión guardada',
    now: 'Ahora', dayTBD: 'Día por confirmar', room: 'Sala {n}', talks: ['{n} charla', '{n} charlas'],
    showEarlier: ['Ver {n} franja anterior', 'Ver {n} franjas anteriores'],
    hideEarlier: ['Ocultar {n} franja anterior', 'Ocultar {n} franjas anteriores'],
    noResults: 'No encontramos sesiones', noResultsHint: 'Prueba con otro filtro u otra búsqueda.',
    savedNote: 'Las sesiones guardadas quedan solo en este dispositivo. Para verlas en otro, guárdalas también allí.',
    addAllSaved: ['Añadir {n} sesión guardada al calendario (.ics)', 'Añadir las {n} guardadas al calendario (.ics)'],
    noSaved: 'No tienes sesiones guardadas', noSavedIn: 'No tienes sesiones guardadas en {format}',
    noSavedHint: 'Toca el marcador de una sesión para guardarla aquí.',
    comingSoon: 'Próximamente', comingSoonHint: 'Pronto anunciaremos las sesiones de {format}.',
    backToSessions: 'Volver a las sesiones', backToSpeakers: 'Volver a los ponentes',
    aboutSession: 'Sobre esta sesión', about: 'Biografía', capacity: 'Cupo: {n}',
    addToCalendar: 'Añadir al calendario', googleCalendar: 'Google Calendar', downloadIcs: 'Descargar .ics',
    quickLinks: 'Accesos rápidos', allSessions: 'Todas las sesiones', allSpeakers: 'Todos los ponentes',
    speakerCount: ['{n} ponente en {event}.', '{n} ponentes en {event}.'],
    speaker: 'Ponente', noBio: 'Biografía próximamente.', noSessions: 'Aún no hay sesiones.',
    loading: 'Cargando la agenda…', loadError: 'No pudimos cargar la agenda',
    loadErrorHint: 'Hubo un problema al cargar data.json. Revisa que el archivo exista y sea JSON válido, y vuelve a intentarlo.',
    technicalDetails: 'Detalles técnicos', tryAgain: 'Reintentar',
    cookieLabel: 'Aviso de cookies',
    cookieText: 'Al usar este sitio aceptas el uso de cookies. Las usamos para que el sitio funcione bien y para entender cómo se usa.',
    cookieAccept: 'Aceptar', registration: 'Registro',
  },
```

Also set `locale: 'es-CO'` (or your country) and, if you like, `timeFormat: '24h'`.
</details>

## Good to know

- **Link previews:** the card people see when they share your link comes from `share` in `event.config.js` and your page title. Previews can't run JavaScript, so the **Link previews** workflow copies those values into the top of `index.html` whenever the config changes on `main`. If you don't use GitHub Actions, run `node scripts/write-meta.mjs` after editing the config. Set `share.url` to your site's address so previews can load `share.image`.
- **Browsers:** colors are derived from your `theme` with CSS `color-mix()`, which needs Safari 16.2, Chrome 111, Firefox 113 or newer (all from early 2023). Older browsers still show the site, with plain format chips and default borders.
- **Privacy:** Google Analytics and the cookie notice stay off until you add a measurement ID. The page loads fonts from Google Fonts. If your event needs a stricter privacy policy, host the fonts yourself.
- **External resources:** if you add a new script, font, or API, update the `Content-Security-Policy` tag in `index.html`, or the browser will block it.
- **Your content:** the license covers this code. You're responsible for having the rights to any photos, logos, and text you add.

## Support

This template is released as-is. We share it so other events can use it, but we can't promise to answer issues, review pull requests, or help with your setup. Fork it and make it your own.

If you find a bug or a security problem, you're still welcome to tell us: see [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Credits

Built for the annual [NPA Summit](https://newsproduct.org/summit) by the [News Product Alliance](https://newsproduct.org/), a nonprofit that helps newsrooms understand what their audiences need and deliver it.

Initial contributors:

- [Samanta Leguizamón](https://www.linkedin.com/in/samanta-leguizam%C3%B3n/)
- [Scott Klein](https://www.linkedin.com/in/kleinmatic/)

## License

[MIT](LICENSE). Copyright (c) 2026 News Product Alliance.
