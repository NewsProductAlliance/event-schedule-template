// Zero-dependency tests for the load-test harness (scripts/load-test.mjs).
// The pure summary/verdict logic is what's worth guarding; the network runner
// is exercised with an injected fetch (no real requests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  percentile, summarize, verdict, timeRequest, runLoad, DEFAULT_PATHS,
} from '../scripts/loadtest.mjs';

test('percentile uses nearest-rank and handles the empty case', () => {
  const xs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(percentile(xs, 50), 50);
  assert.equal(percentile(xs, 95), 100);
  assert.equal(percentile(xs, 100), 100);
  assert.equal(percentile([], 95), 0);
  assert.equal(percentile([42], 95), 42);
});

test('summarize counts ok/failed, statuses, and latency percentiles', () => {
  const results = [
    { status: 200, ok: true, ms: 10 },
    { status: 200, ok: true, ms: 20 },
    { status: 200, ok: true, ms: 30 },
    { status: 500, ok: false, ms: 40 },
  ];
  const s = summarize(results);
  assert.equal(s.total, 4);
  assert.equal(s.ok, 3);
  assert.equal(s.failed, 1);
  assert.equal(s.errorRate, 0.25);
  assert.deepEqual(s.statusCounts, { 200: 3, 500: 1 });
  assert.equal(s.min, 10);
  assert.equal(s.max, 40);
  assert.equal(s.p50, 20);
});

test('verdict gates on error rate; latency only when a budget is given', () => {
  // a clean burst passes even with high latency — latency isn't gated by default
  // because client-side connection pooling makes the number unreliable
  assert.equal(verdict({ errorRate: 0, p95: 9999 }).pass, true);

  const tooManyErrors = verdict({ errorRate: 0.5, p95: 100 });
  assert.equal(tooManyErrors.pass, false);
  assert.match(tooManyErrors.reasons.join(), /error rate/);

  // p95 is gated only when an explicit budget is passed
  const tooSlow = verdict({ errorRate: 0, p95: 9999 }, { p95BudgetMs: 1500 });
  assert.equal(tooSlow.pass, false);
  assert.match(tooSlow.reasons.join(), /p95/);
  assert.equal(verdict({ errorRate: 0, p95: 100 }, { p95BudgetMs: 1500 }).pass, true);

  // custom error budget
  assert.equal(verdict({ errorRate: 0.02, p95: 100 }, { maxErrorRate: 0.05 }).pass, true);
});

test('timeRequest records status/ok/latency from an injected fetch + clock', async () => {
  let t = 0;
  const clock = () => { const v = t; t += 7; return v; };
  const fetchImpl = async () => ({ status: 200, ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
  const r = await timeRequest('https://x/data.json', { fetchImpl, clock });
  assert.equal(r.status, 200);
  assert.equal(r.ok, true);
  assert.equal(r.ms, 7);
});

test('timeRequest reports a thrown request as status 0 / not ok (never rejects)', async () => {
  const fetchImpl = async () => { throw new Error('ECONNRESET'); };
  const r = await timeRequest('https://x/', { fetchImpl, clock: () => 0 });
  assert.equal(r.status, 0);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ECONNRESET');
});

test('runLoad issues vus × paths requests against absolute URLs', async () => {
  const hits = [];
  const fetchImpl = async (u) => { hits.push(u); return { status: 200, ok: true, arrayBuffer: async () => new ArrayBuffer(0) }; };
  const results = await runLoad('https://your-site.example', {
    vus: 3, paths: ['/', '/data.json'], fetchImpl, clock: () => 0,
  });
  assert.equal(results.length, 6);                 // 3 visitors × 2 paths
  assert.equal(hits.filter((u) => u.endsWith('/data.json')).length, 3);
  assert.ok(hits.every((u) => u.startsWith('https://your-site.example/')));
  assert.ok(results.every((r) => r.ok));
});

test('DEFAULT_PATHS covers the page and the baked data file', () => {
  assert.deepEqual(DEFAULT_PATHS, ['/', '/data.json']);
});
