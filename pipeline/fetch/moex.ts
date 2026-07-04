/**
 * MOEX ISS connector — free, delayed, no key.
 *   - CNYRUB_TOM  : exchange CNY/RUB benchmark (post-2024-sanctions the liquid pair)
 *   - Si / CR futures : price, volume, open interest (factor D6 speculative positioning)
 *
 * Docs: https://iss.moex.com/iss/reference/
 */
import { fetchJSON } from '../lib/http.ts';
import { warn } from '../lib/util.ts';

interface IssBlock {
  columns: string[];
  data: any[][];
}
function toObjects(b: IssBlock | undefined): Record<string, any>[] {
  if (!b?.data) return [];
  return b.data.map((row) => Object.fromEntries(b.columns.map((c, i) => [c, row[i]])));
}

export interface ExRate {
  value: number | null;
  board: string;
  updated: string | null;
  source: 'MOEX';
}

export async function fetchCnyRubTom(): Promise<ExRate> {
  const url =
    'https://iss.moex.com/iss/engines/currency/markets/selt/securities/CNYRUB_TOM.json' +
    '?iss.meta=off&iss.only=securities,marketdata';
  try {
    const j: any = await fetchJSON(url);
    const md = toObjects(j.marketdata).find((r) => r.BOARDID === 'CETS') ?? toObjects(j.marketdata)[0];
    const sec = toObjects(j.securities).find((r) => r.BOARDID === 'CETS') ?? toObjects(j.securities)[0];
    const value =
      md?.LAST ?? md?.MARKETPRICE ?? md?.WAPRICE ?? md?.LCLOSEPRICE ?? sec?.PREVPRICE ?? null;
    return {
      value: value != null ? Number(value) : null,
      board: 'CNYRUB_TOM',
      updated: md?.SYSTIME ?? md?.UPDATETIME ?? sec?.PREVDATE ?? null,
      source: 'MOEX',
    };
  } catch (e) {
    warn('moex', `CNYRUB_TOM unavailable: ${(e as Error).message}`);
    return { value: null, board: 'CNYRUB_TOM', updated: null, source: 'MOEX' };
  }
}

export interface FuturesInfo {
  ticker: string; // 'Si' | 'CR'
  front_secid: string | null;
  last: number | null;
  volume: number | null; // contracts traded today, front contract
  open_interest_front: number | null;
  open_interest_total: number | null; // summed across the whole series
  updated: string | null;
  source: 'MOEX';
}

const MONTH_CODES = 'FGHJKMNQUVXZ';

/**
 * Fetch price/volume/OI for a futures series (Si = USD/RUB, CR = CNY/RUB).
 * Picks the nearest non-expired contract as "front"; sums OI across the series.
 */
export async function fetchFutures(ticker: 'Si' | 'CR'): Promise<FuturesInfo> {
  const empty: FuturesInfo = {
    ticker,
    front_secid: null,
    last: null,
    volume: null,
    open_interest_front: null,
    open_interest_total: null,
    updated: null,
    source: 'MOEX',
  };
  const url =
    'https://iss.moex.com/iss/engines/futures/markets/forts/securities.json' +
    '?iss.meta=off&iss.only=securities,marketdata';
  try {
    const j: any = await fetchJSON(url);
    const secs = toObjects(j.securities);
    const mds = toObjects(j.marketdata);
    const mdBy: Record<string, any> = {};
    for (const m of mds) mdBy[m.SECID] = m;

    const re = new RegExp(`^${ticker}[${MONTH_CODES}]\\d$`); // e.g. SiU6, CRZ6
    const contracts = secs.filter((s) => re.test(String(s.SECID)));
    if (!contracts.length) return empty;

    const todayISO = new Date().toISOString().slice(0, 10);
    const live = contracts
      .filter((s) => !s.LASTDELDATE || String(s.LASTDELDATE) >= todayISO)
      .sort((a, b) => String(a.LASTDELDATE).localeCompare(String(b.LASTDELDATE)));
    const front = live[0] ?? contracts[0];
    const frontMd = mdBy[front.SECID] ?? {};

    let oiTotal = 0;
    let anyOi = false;
    for (const c of contracts) {
      const oi = mdBy[c.SECID]?.OPENPOSITION;
      if (oi != null) {
        oiTotal += Number(oi);
        anyOi = true;
      }
    }

    return {
      ticker,
      front_secid: String(front.SECID),
      last: frontMd.LAST ?? frontMd.LASTSETTLEPRICE ?? front.PREVSETTLEPRICE ?? null,
      volume: frontMd.VOLTODAY ?? null,
      open_interest_front: frontMd.OPENPOSITION ?? null,
      open_interest_total: anyOi ? oiTotal : null,
      updated: frontMd.SYSTIME ?? frontMd.TIME ?? null,
      source: 'MOEX',
    };
  } catch (e) {
    warn('moex', `${ticker} futures unavailable: ${(e as Error).message}`);
    return empty;
  }
}
