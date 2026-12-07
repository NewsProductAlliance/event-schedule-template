// Writes the page title and link preview tags in index.html from event.config.js.
//
// Link previews (Slack, WhatsApp, LinkedIn, X, iMessage…) read the raw HTML and
// don't run JavaScript, so these tags can't read the config in the browser like
// the rest of the page does. This script copies the values in instead. The
// "Link previews" workflow runs it whenever event.config.js changes on main, so
// you don't have to. To run it yourself:
//
//   node scripts/write-meta.mjs          # update index.html
//   node scripts/write-meta.mjs --check  # exit 1 if index.html is out of date

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const START = '<!-- link-preview:start';
export const END = '<!-- link-preview:end -->';

export function loadConfig(source) {
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox);
  return sandbox.window.EVENT_CONFIG || {};
}

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The page title follows `strings.pageTitle` in the config, else the English
// default in index.html, so the tab and the preview always agree.
export function pageTitle(config, html) {
  const fallback = (html.match(/pageTitle:'([^']*)'/) || [])[1] || '{event}';
  const pattern = (config.strings && config.strings.pageTitle) || fallback;
  return pattern.replace(/\{event\}/g, config.name || 'Event');
}

// An image or page address that previews can fetch: absolute http(s) only.
// A relative image path resolves against `share.url`.
export function absoluteUrl(value, base) {
  if (!value) return '';
  try {
    const u = base ? new URL(value, base) : new URL(value);
    return /^https?:$/.test(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

export function metaBlock(config, html) {
  const share = config.share || {};
  const title = pageTitle(config, html);
  const description = share.description || `${config.programTitle || 'Program'} for ${config.name || 'the event'}.`;
  const url = absoluteUrl(share.url);
  const image = absoluteUrl(share.image, url || undefined);
  const lines = [
    `${START} (written by scripts/write-meta.mjs from event.config.js; edit the config, not these lines) -->`,
    `<title>${attr(title)}</title>`,
    `<meta name="description" content="${attr(description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
  ];
  if (url) lines.push(`<meta property="og:url" content="${attr(url)}">`);
  if (image) lines.push(`<meta property="og:image" content="${attr(image)}">`);
  lines.push(
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${attr(title)}">`,
    `<meta name="twitter:description" content="${attr(description)}">`,
  );
  if (image) lines.push(`<meta name="twitter:image" content="${attr(image)}">`);
  lines.push(END);
  return lines.join('\n');
}

export function writeMeta(html, config) {
  const a = html.indexOf(START);
  const b = html.indexOf(END);
  if (a === -1 || b === -1 || b < a) throw new Error('index.html has no link-preview markers');
  return html.slice(0, a) + metaBlock(config, html) + html.slice(b + END.length);
}

// Run the command-line part only when this file is the script being executed,
// not when a test imports it. Compare file URLs: a raw path differs from the URL
// when the folder has a space in its name or on Windows.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const htmlPath = join(ROOT, 'index.html');
  const html = readFileSync(htmlPath, 'utf8');
  const config = loadConfig(readFileSync(join(ROOT, 'event.config.js'), 'utf8'));
  const next = writeMeta(html, config);
  const share = config.share || {};
  if (share.image && !absoluteUrl(share.image, absoluteUrl(share.url) || undefined)) {
    console.warn('share.image is skipped: set share.url (or use a full https:// address) so previews can fetch it.');
  }
  if (process.argv.includes('--check')) {
    if (next !== html) {
      console.error('index.html link preview tags are out of date. Run: node scripts/write-meta.mjs');
      process.exit(1);
    }
    console.log('Link preview tags are up to date.');
  } else if (next === html) {
    console.log('Link preview tags already match event.config.js.');
  } else {
    writeFileSync(htmlPath, next);
    console.log('Updated the link preview tags in index.html.');
  }
}
