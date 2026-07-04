/**
 * Oil connector — deterministic, no key.
 *   - Brent : Yahoo Finance chart API, front-month future "BZ=F" (keyless JSON)
 *   - Urals : NOT publicly available daily -> proxy = Brent - discount.
 *             Discount is maintained in data/config.json from monthly Minfin/analytics
 *             publications and is ALWAYS surfaced as an estimate.
 */
import { fetchJSON } from '../lib/http.ts';
import { warn } from '../lib/util.ts';

export interface OilQuote {
  symbol: string;
  value: number | null;
  date: string | null;
  source: string;
}

export async function fetchBrent(): Promise<OilQuote> {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=1d&range=5d';
  try {
    const j: any = await fetchJSON(url, {
      timeoutMs: 15000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ru-fx-monitor/0.1)' },
    });
    const meta = j?.chart?.result?.[0]?.meta;
    const value = typeof meta?.regularMarketPrice === 'number' ? meta.regularMarketPrice : null;
    const t = meta?.regularMarketTime;
    const date = t ? new Date(t * 1000).toISOString().slice(0, 10) : null;
    return { symbol: 'BZ=F', value, date, source: 'Yahoo Finance (BZ=F, Brent front-month)' };
  } catch (e) {
    warn('oil', `Brent unavailable: ${(e as Error).message}`);
    return { symbol: 'BZ=F', value: null, date: null, source: 'Yahoo Finance (BZ=F, Brent front-month)' };
  }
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
    based_on: 'Brent (BZ=F) − дисконт',
    estimate: true,
    note: discountNote,
  };
}
