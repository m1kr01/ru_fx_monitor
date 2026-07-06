/**
 * Oil connector — deterministic, no key, resilient.
 *   Brent via a FALLBACK CHAIN of two independent public sources:
 *     1. Yahoo Finance chart API, front-month future "BZ=F"  (real-time-ish)
 *     2. FRED (St. Louis Fed) series DCOILBRENTEU             (official, ~week lag)
 *   If every source is unreachable, the caller falls back to the last-good value
 *   cached in data/oil_cache.json (surfaced with oil_as_of + a stale flag).
 *   A daily run must NEVER fail because of oil — every path degrades to null/cache.
 *
 *   Urals is not published daily -> proxy = Brent - discount (always an estimate).
 */
import { fetchJSON, fetchText } from '../lib/http.ts';
import { warn } from '../lib/util.ts';

export interface BrentLive {
  value: number;
  date: string | null; // quote date YYYY-MM-DD
  ts: string; // ISO timestamp the quote is as-of
  source: string;
}

export interface OilCache {
  value: number | null;
  date: string | null;
  source: string;
  oil_as_of: string | null;
}

export interface OilResult {
  value: number | null;
  date: string | null;
  source: string;
  oil_as_of: string | null; // when the value is truly as-of
  from_cache: boolean;
  stale: boolean; // value older than 24h
}

const STALE_MS = 24 * 60 * 60 * 1000;

/** Source 1: Yahoo Finance BZ=F. Returns null on any failure. */
export async function fetchBrentYahoo(): Promise<BrentLive | null> {
  try {
    const j: any = await fetchJSON(
      'https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=1d&range=5d',
      { timeoutMs: 15000, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ru-fx-monitor/0.1)' } },
    );
    const meta = j?.chart?.result?.[0]?.meta;
    const value = typeof meta?.regularMarketPrice === 'number' ? meta.regularMarketPrice : null;
    if (value == null || !Number.isFinite(value)) return null;
    const t = meta?.regularMarketTime;
    const ts = t ? new Date(t * 1000).toISOString() : new Date().toISOString();
    return { value, date: ts.slice(0, 10), ts, source: 'Yahoo Finance (BZ=F)' };
  } catch (e) {
    warn('oil', `Yahoo Brent failed: ${(e as Error).message}`);
    return null;
  }
}

/** Source 2: FRED DCOILBRENTEU (official, lagged). Returns null on any failure. */
export async function fetchBrentFred(): Promise<BrentLive | null> {
  try {
    const csv = await fetchText('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DCOILBRENTEU', {
      timeoutMs: 15000,
    });
    const rows = csv.trim().split(/\r?\n/).slice(1); // drop header
    for (let i = rows.length - 1; i >= 0; i--) {
      const [date, val] = rows[i].split(',');
      const v = Number(val);
      if (val && val !== '.' && Number.isFinite(v)) {
        return { value: v, date, ts: `${date}T00:00:00Z`, source: 'FRED (DCOILBRENTEU)' };
      }
    }
    return null;
  } catch (e) {
    warn('oil', `FRED Brent failed: ${(e as Error).message}`);
    return null;
  }
}

/** Try each source in order; first finite value wins. Never throws. */
export async function fetchBrentLive(
  sources: Array<() => Promise<BrentLive | null>> = [fetchBrentYahoo, fetchBrentFred],
): Promise<BrentLive | null> {
  for (const src of sources) {
    try {
      const r = await src();
      if (r && Number.isFinite(r.value)) return r;
    } catch (e) {
      warn('oil', `source threw: ${(e as Error).message}`);
    }
  }
  return null;
}

/**
 * Pure resilience logic (no I/O) — easy to unit-test with a mocked failure:
 *   live present         -> use it (mark stale if its ts is >24h old)
 *   live null + cache     -> use cache, from_cache:true
 *   live null + no cache  -> value:null (never throws)
 */
export function buildOilResult(
  live: BrentLive | null,
  cached: OilCache | null,
  nowMs: number,
): OilResult {
  if (live) {
    return {
      value: live.value,
      date: live.date,
      source: live.source,
      oil_as_of: live.ts,
      from_cache: false,
      stale: nowMs - Date.parse(live.ts) > STALE_MS,
    };
  }
  if (cached && cached.value != null) {
    const asOf = cached.oil_as_of ?? (cached.date ? `${cached.date}T00:00:00Z` : null);
    return {
      value: cached.value,
      date: cached.date,
      source: `${cached.source} (кеш)`,
      oil_as_of: asOf,
      from_cache: true,
      stale: asOf ? nowMs - Date.parse(asOf) > STALE_MS : true,
    };
  }
  return { value: null, date: null, source: 'нет источников', oil_as_of: null, from_cache: false, stale: true };
}

export interface UralsProxy {
  value: number | null;
  discount_usd: number;
  based_on: string;
  estimate: true;
  note: string;
}

export function computeUralsProxy(
  brent: number | null,
  discountUsd: number,
  discountNote: string,
): UralsProxy {
  return {
    value: brent != null ? Math.round((brent - discountUsd) * 100) / 100 : null,
    discount_usd: discountUsd,
    based_on: 'Brent (BZ=F/FRED) − дисконт',
    estimate: true,
    note: discountNote,
  };
}
