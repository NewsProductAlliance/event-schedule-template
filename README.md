# Event Schedule Template

A fast, mobile-friendly schedule site for conferences and events. Attendees can browse sessions and speakers, filter and search the program, save sessions, and add them to their calendars.

It's a static site with no framework, no build step, and no backend, so it can run on almost any web host, including free tiers.

## Features

- List and Grid views of the program, by day and room
- Speaker directory and profile pages
- Search and filters by session format
- Saved sessions, stored in each visitor's browser
- Google Calendar links and `.ics` downloads
- "Happening now" behavior based on the venue's time zone, not the visitor's
- Optional sponsors footer, ticket button, and Google Analytics

## Quick start

1. Click **Use this template** on GitHub to create your own copy, then clone it.
2. Start a local server in the project folder:

   ```sh
   python3 -m http.server 8000
   ```

3. Open <http://127.0.0.1:8000>. Opening `index.html` directly won't work, because the page has to fetch `data.json`.

## Make it yours

1. **Edit `event.config.js`.** Set your event name, dates, time zone, venue, session formats, rooms, colors, and sponsors. Each setting is explained in the file.
2. **Replace `assets/logo.svg`** and the example logos in `assets/sponsors/`.
3. **Add your program to `data.json`**, by hand or from Airtable. See [Adding your program](#adding-your-program).
4. **Update the link preview tags** near the top of `index.html`. Link previews don't run JavaScript, so these can't come from the config file.
5. **Publish it.** See [Deploying](#deploying).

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
| `Day` | Yes | A date (`2030-05-14`), day number (`1`), or weekday in your `locale` (`Tuesday`) |
| `Time` | Yes | Use 12-hour format: `09:00 AM - 10:15 AM` |
| `Format` | No | Match a value from `filters` in `event.config.js`. Leave it empty, with no description or speakers, for a slim row such as a break |
| `Room` | No | |
| `Speaker Form` | No | Speaker names, separated by commas |
| `Description` | No | Supports links, written as `[text](https://example.org)` |
| `Capacity` | No | |
| `Recording` | No | `yes` or `No`. Leave it empty to show nothing |

A `Format` of `Coworking` is treated specially: all of a day's coworking entries combine into one card that shows their full hours.

### Using Airtable

If your team prefers to edit in Airtable, the included script can generate `data.json` and download the headshots:

1. Create a base with two tables named `Speakers` and `Schedule`, using the fields above.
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

Upload the project folder to any static host. There's no build command, and the output directory is the project root.

- **Cloudflare Pages or Netlify:** connect your repository. Both read the cache rules in `_headers`.
- **GitHub Pages:** in **Settings → Pages**, deploy from the `main` branch.

## Tests

The tests use Node's built-in runner, so there's nothing to install:

```sh
node --test
```

## Good to know

- **Language:** day and date labels follow `locale` in `event.config.js`. Other interface text is in English, inside `index.html`.
- **Privacy:** Google Analytics and the cookie notice stay off until you add a measurement ID. The page loads fonts from Google Fonts. If your event needs a stricter privacy policy, host the fonts yourself.
- **External resources:** if you add a new script, font, or API, update the `Content-Security-Policy` tag in `index.html`, or the browser will block it.
- **Your content:** the license covers this code. You're responsible for having the rights to any photos, logos, and text you add.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Originally built by the [News Product Alliance](https://newsproduct.org) for its Summit.
