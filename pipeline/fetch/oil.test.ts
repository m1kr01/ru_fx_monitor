/**
 * Oil resilience tests — pure logic, no network. The "mocked network failure" is
 * simply passing live=null (all sources down) / a throwing source into fetchBrentLive.
 *
 * Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOilResult, fetchBrentLive, type BrentLive, type OilCache } from './oil.ts';

const NOW = Date.parse('2026-07-06T12:00:00Z');
const freshLive: BrentLive = { value: 71.9, date: '2026-07-06', ts: '2026-07-06T11:00:00Z', source: 'Yahoo Finance (BZ=F)' };
const staleLive: BrentLive = { value: 70.0, date: '2026-06-29', ts: '2026-06-29T00:00:00Z', source: 'FRED (DCOILBRENTEU)' };
const cache: OilCache = { value: 68.5, date: '2026-07-04', source: 'Yahoo Finance (BZ=F)', oil_as_of: '2026-07-04T11:00:00Z' };

test('fresh live value is used and not flagged stale', () => {
  const r = buildOilResult(freshLive, cache, NOW);
  assert.equal(r.value, 71.9);
  assert.equal(r.from_cache, false);
  assert.equal(r.stale, false);
});

test('live value older than 24h is flagged stale', () => {
  const r = buildOilResult(staleLive, cache, NOW);
  assert.equal(r.value, 70.0);
  assert.equal(r.from_cache, false);
  assert.equal(r.stale, true);
});

test('all sources fail -> falls back to cache (mocked network outage)', () => {
  const r = buildOilResult(null, cache, NOW);
  assert.equal(r.value, 68.5);
  assert.equal(r.from_cache, true);
  assert.ok(r.source.includes('кеш'));
  assert.equal(r.oil_as_of, '2026-07-04T11:00:00Z');
  assert.equal(r.stale, true); // cache from 2 days ago
});

test('all sources fail and no cache -> null value, never throws', () => {
  const r = buildOilResult(null, null, NOW);
  assert.equal(r.value, null);
  assert.equal(r.from_cache, false);
  assert.equal(r.stale, true);
});

test('fetchBrentLive swallows a throwing/failing source chain -> null (daily never crashes)', async () => {
  const r = await fetchBrentLive([
    async () => {
      throw new Error('network down');
    },
    async () => null,
  ]);
  assert.equal(r, null);
});

test('fetchBrentLive returns the first successful source', async () => {
  const good: BrentLive = { value: 72.1, date: '2026-07-06', ts: '2026-07-06T10:00:00Z', source: 'test' };
  const r = await fetchBrentLive([async () => null, async () => good]);
  assert.equal(r?.value, 72.1);
});
