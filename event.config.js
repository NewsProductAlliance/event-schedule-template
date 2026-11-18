// Everything specific to your event lives here. Edit this file, then replace
// data.json with your program. See README.md for each step.
window.EVENT_CONFIG = {
  // Shown in the header, page title, and calendar exports.
  name: 'Example Conference 2030',
  programTitle: 'Conference Program',
  tagline: "Explore this year's full schedule!",
  dateLabel: '14–16 May',

  // Link previews, the card shown when someone shares the site in Slack, WhatsApp,
  // LinkedIn or X. Previews can't run JavaScript, so scripts/write-meta.mjs copies
  // these into index.html. The "Link previews" workflow does that for you whenever
  // this file changes on main. The preview title is the page title (`pageTitle`).
  share: {
    description: 'Explore the program for Example Conference 2030.',
    // The site's public address, such as https://schedule.example.org.
    url: '',
    // Optional image, ideally 1200×630. A path like 'assets/share.png' needs `url`.
    image: '',
  },

  // Your organization. The logo links to `url`. Leave `logo` empty to show the name as text.
  org: { name: 'Example Organization', url: 'https://example.org', logo: 'assets/logo.svg' },

  // One YYYY-MM-DD entry per event day, in order.
  days: ['2030-05-14', '2030-05-15', '2030-05-16'],

  // The venue's IANA time zone, such as America/Bogota or Europe/Madrid.
  // "Happening now" and calendar exports use it.
  timeZone: 'America/New_York',

  // Language and region for day names, dates, and plural rules, such as 'es-CO' or 'pt-BR'.
  locale: 'en-US',

  // '12h' (9:00 AM) or '24h' (09:00). Leave empty to follow `locale`.
  timeFormat: '',

  // Optional. Translate or reword any interface text. Anything not listed stays in
  // English. "{n}", "{event}" and "{format}" are filled in; a two-item list is
  // [singular, plural]. The full list of keys is STRINGS_DEFAULT in index.html.
  // Example:
  //   strings: { sessions: 'Sesiones', speakers: 'Ponentes', now: 'Ahora',
  //              talks: ['{n} charla', '{n} charlas'] },
  strings: {},

  // `address` is used for the map link and calendar invites.
  venue: {
    name: 'Example Convention Center',
    city: 'Springfield, USA',
    address: '123 Example Street, Springfield, USA',
  },

  // Optional. Leave `ticketUrl` empty to hide the button.
  ticketUrl: '',
  ticketLabel: 'Get your ticket',

  // Optional link to an attendee guide. Leave `url` empty to hide it.
  guide: { url: '', label: 'Attendee Guide' },

  // Session formats shown as filter chips. Each must match the `Format` value in your data.
  filters: ['Keynote', 'Interactive Workshop', 'Masterclass', 'Panel', 'Show & Tell', 'Side Events'],

  // Optional. How each session format looks and behaves, keyed by its `Format` value.
  //   style  chip color: 'primary', 'secondary', 'light', 'soft', 'dark', 'accent',
  //          'accent-soft', 'neutral' or 'muted'. All follow `theme` except 'neutral'.
  //          Formats not listed here get a plain chip.
  //   group  true: concurrent sessions of this format in the same room collapse into
  //          one card, such as a run of lightning talks. Its filter chip lists them.
  //   daily  true: a day's sessions of this format merge into one card showing their
  //          hours, placed by the time slot when it opens, such as coworking.
  formats: {
    'Keynote': { style: 'primary' },
    'Panel': { style: 'light' },
    'Interactive Workshop': { style: 'secondary' },
    'Masterclass': { style: 'dark' },
    'Show & Tell': { style: 'accent', group: true },
    'Side Events': { style: 'accent' },
    'Coworking': { style: 'muted', daily: true },
  },

  // Column order for the Grid view. Rooms not listed appear after these.
  rooms: ['Main Hall', 'Room 201', 'Room 202', 'Room 105', 'Terrace', 'Lobby'],

  // Optional short notes shown on cards, keyed by session title.
  cardNotes: { 'Lunch Break': 'Lunch is served in the lobby' },

  // Speaker slugs to leave out of the Speakers page, such as 'staff-team'.
  hiddenSpeakers: [],

  // Optional brand colors. Remove a line to keep the default.
  theme: {
    primary: '#418a9e',
    dark: '#436c6f',
    light: '#81c0c9',
    accent: '#dc3b4e',
    text: '#474747',
  },

  // Optional. Google Analytics only loads, and the cookie notice only appears,
  // when you add a GA4 measurement ID such as 'G-XXXXXXXXXX'.
  analytics: { ga4: '' },

  // Each inner list is a tier, largest logos first. Leave `tiers` and `allies`
  // empty to hide the footer.
  sponsors: {
    title: 'Thank you to our sponsors',
    tiers: [
      [
        { name: 'Sponsor One', logo: 'assets/sponsors/example-1.svg', url: 'https://example.org' },
        { name: 'Sponsor Two', logo: 'assets/sponsors/example-2.svg', url: 'https://example.org' },
      ],
    ],
    alliesLabel: 'With thanks to our partners',
    allies: [],
  },
};
