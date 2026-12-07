// Zero-dependency load test for the deployed static site.
//
// ⚠️ ON-DEMAND ONLY. This script makes real network requests against a live
// deployment and must NEVER run automatically — not in CI, not on deploy. You
// run it by hand, a few times (e.g. before the public launch). CI only runs the
// pure unit tests in tests/ (node --test), which stub fetch and hit no network.
//
// The whole point of baking (#5) is that the page no longer calls Airtable per
// visitor — it fetches a same-origin data.json from Cloudflare's CDN — so a
// crowd of attendees opening it at once should be served trivially. This script
// checks that: it fires N concurrent "visitors", each requesting the page and
// data.json (and optionally a headshot), then reports status codes + latency
// percentiles. The PASS/FAIL gate is the ERROR RATE (the real overload signal).
//
//   node scripts/loadtest.mjs https://your-site.example --vus 400
//   node scripts/loadtest.mjs https://your-site.example --vus 400 --paths /,/data.json,/assets/headshots/attEXAMPLE.jpeg
//
// Needs the baked site live (post-#22); run against the #22 PREVIEW url before
// then. Against production before #22 it will see the Airtable-path 401s —
// itself a useful signal that the baked deploy isn't live.
//
// ⚠️ Latency caveat: Node's fetch (undici) pools only a few connections per
// origin, so a big burst queues client-side and the reported latency reflects
// OUR test client, not the CDN. That's why latency isn't gated by default (pass
// --p95-budget to gate it). For precise, sustained concurrency use a dedicated
// tool (k6/vegeta). For a static CDN page the question that matters is answered
// here: does a burst of attendees get served without errors?

import { argv, exit, env } from 'node:process';
import { pathToFileURL } from 'node:url';

export const DEFAULT_PATHS = ['/', '/data.json'];
// The hard gate is the error rate — that's what actually signals the server
// buckling under a crowd. Latency is reported but NOT gated by default: Node's
// fetch (undici) pools only a handful of connections per origin, so a big burst
// queues client-side and the measured latency reflects our test client, not the
// CDN. Pass an explicit budget (--p95-budget) only when the client concurrency
// is known to be realistic.
export const DEFAULT_BUDGET = { maxErrorRate: 0.01, p95BudgetMs: null };

// Nearest-rank percentile of an array of numbers. Pure.
export function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

// Reduce raw per-request results to a summary. Pure.
export function summarize(results) {
  const lat = results.map((r) => r.ms);
  const statusCounts = {};
  let ok = 0;
  for (const r of results) {
    statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
    if (r.ok) ok++;
  }
  return {
    total: results.length,
    ok,
    failed: results.length - ok,
    errorRate: results.length ? (results.length - ok) / results.length : 0,
    statusCounts,
    min: lat.length ? Math.min(...lat) : 0,
    p50: percentile(lat, 50),
    p95: percentile(lat, 95),
    p99: percentile(lat, 99),
    max: lat.length ? Math.max(...lat) : 0,
  };
}

// Pass/fail against a budget. Error rate is always gated; p95 latency is only
// gated when a budget is given (null/undefined = informational). Pure.
export function verdict(summary, { maxErrorRate = DEFAULT_BUDGET.maxErrorRate, p95BudgetMs = DEFAULT_BUDGET.p95BudgetMs } = {}) {
  const reasons = [];
  if (summary.errorRate > maxErrorRate) {
    reasons.push(`error rate ${(summary.errorRate * 100).toFixed(2)}% > ${(maxErrorRate * 100).toFixed(2)}%`);
  }
  if (p95BudgetMs != null && summary.p95 > p95BudgetMs) reasons.push(`p95 ${summary.p95}ms > ${p95BudgetMs}ms`);
  return { pass: reasons.length === 0, reasons };
}

// One timed request. fetchImpl + clock injectable for tests.
export async function timeRequest(url, { fetchImpl = fetch, clock = () => performance.now() } = {}) {
  const t0 = clock();
  try {
    const r = await fetchImpl(url, { redirect: 'follow' });
    await r.arrayBuffer().catch(() => {}); // drain body so timing includes transfer
    return { url, status: r.status, ok: r.ok, ms: Math.round(clock() - t0) };
  } catch (e) {
    return { url, status: 0, ok: false, ms: Math.round(clock() - t0), error: e.message };
  }
}

// Fire `vus` virtual users concurrently, each requesting every path once.
// fetchImpl/clock injectable for tests (no real network).
export async function runLoad(base, { vus = 400, paths = DEFAULT_PATHS, fetchImpl = fetch, clock } = {}) {
  const urls = [];
  for (let i = 0; i < vus; i++) for (const p of paths) urls.push(new URL(p, base).href);
  return Promise.all(urls.map((u) => timeRequest(u, { fetchImpl, clock })));
}

// Run only when invoked directly (not when imported by tests).
// Compare file URLs: a raw path differs from the URL when the folder has a
// space in its name or on Windows, and then the script silently did nothing.
if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  const args = argv.slice(2);
  const base = args.find((a) => !a.startsWith('-')) || env.BASE_URL;
  if (!base) {
    console.error('Usage: node scripts/loadtest.mjs <base-url> [--vus N] [--paths /,/data.json]');
    exit(2);
  }
  const getOpt = (name, def) => {
    const i = args.indexOf(name);
    return i > -1 ? args[i + 1] : def;
  };
  const vus = Number(getOpt('--vus', '400'));
  const paths = getOpt('--paths', DEFAULT_PATHS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const p95Arg = getOpt('--p95-budget', null);
  const p95BudgetMs = p95Arg == null ? null : Number(p95Arg);

  console.log(`Load test: ${vus} concurrent visitors × ${paths.length} request(s) each → ${base}`);
  const t0 = performance.now();
  const results = await runLoad(base, { vus, paths });
  const wall = (performance.now() - t0) / 1000;
  const s = summarize(results);

  console.log(`\n${s.total} requests in ${wall.toFixed(2)}s  (${(s.total / wall).toFixed(0)} req/s)`);
  console.log(`status:  ${JSON.stringify(s.statusCounts)}`);
  console.log(`ok ${s.ok}  failed ${s.failed}  (${(s.errorRate * 100).toFixed(2)}% errors)`);
  console.log(`latency ms:  min ${s.min}  p50 ${s.p50}  p95 ${s.p95}  p99 ${s.p99}  max ${s.max}`);
  console.log('(latency includes client-side connection pooling — read it as a hint, not a server SLA)');

  const v = verdict(s, { p95BudgetMs });
  console.log(v.pass ? '\n✅ PASS (no errors under load)' : `\n❌ FAIL: ${v.reasons.join('; ')}`);
  exit(v.pass ? 0 : 1);
}
