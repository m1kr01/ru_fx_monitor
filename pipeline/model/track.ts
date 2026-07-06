/**
 * Track record — deterministic.
 *   - computeActualReturns(month): real month-over-month % move for USD & CNY from CBR.
 *   - buildEntry(): turns a forecast + actuals into a scored track_record row.
 *   - trackStats(): hit-rate, mean abs error, bias hit-rate over closed months.
 *
 * hit is scored on the HEADLINE currency (USD); both actuals are stored.
 */
import type { Bias, TrackRecordEntry, TrackRecordStats } from '../lib/types.ts';
import { fetchDynamics, VAL } from '../fetch/cbr.ts';
import { round } from '../lib/util.ts';

function monthEndValue(points: { date: string; value: number }[], monthKey: string): number | null {
  let v: number | null = null;
  for (const p of points.sort((a, b) => a.date.localeCompare(b.date))) {
    if (p.date.slice(0, 7) === monthKey && Number.isFinite(p.value)) v = p.value;
  }
  return v;
}

/** Real % move for the given month (end of month vs end of previous month). */
export async function computeActualReturns(
  month: string,
): Promise<{ usd: number | null; cny: number | null }> {
  const [y, mo] = month.split('-').map(Number);
  const prev = `${new Date(Date.UTC(y, mo - 2, 1)).getUTCFullYear()}-${String(
    ((mo - 2 + 12) % 12) + 1,
  ).padStart(2, '0')}`;
  const from = new Date(Date.UTC(y, mo - 2, 1)); // first day of previous month
  const to = new Date(Date.UTC(y, mo, 0)); // last day of target month
  // widen a few days so month-ends on weekends still resolve
  from.setUTCDate(from.getUTCDate() - 4);
  to.setUTCDate(to.getUTCDate() + 3);

  const [usdPts, cnyPts] = await Promise.all([
    fetchDynamics(VAL.USD, from, to),
    fetchDynamics(VAL.CNY, from, to),
  ]);

  const pct = (pts: { date: string; value: number }[]): number | null => {
    const cur = monthEndValue(pts, month);
    const pre = monthEndValue(pts, prev);
    return cur != null && pre != null && pre !== 0 ? round((cur / pre - 1) * 100, 2) : null;
  };
  return { usd: pct(usdPts), cny: pct(cnyPts) };
}

/** Signed forecast interval implied by (bias, magnitude range). */
export function signedInterval(bias: Bias, range: [number, number]): [number, number] {
  const [lo, hi] = range;
  if (bias === 'fx_up') return [lo, hi];
  if (bias === 'rub_up') return [-hi, -lo];
  return [-hi, hi]; // flat: within ±hi
}

export function realizedBias(actualPct: number, flatBand = 1): Bias {
  if (Math.abs(actualPct) < flatBand) return 'flat';
  return actualPct > 0 ? 'fx_up' : 'rub_up';
}

export function buildEntry(
  month: string,
  bias: Bias,
  forecast: [number, number],
  actualUsd: number | null,
  actualCny: number | null,
  revisionNotes = '',
  methodologyVersion = 1,
  forecastCny?: [number, number],
): TrackRecordEntry {
  let hit: boolean | null = null;
  let error_pp: number | null = null;
  if (actualUsd != null) {
    const [lo, hi] = signedInterval(bias, forecast);
    hit = actualUsd >= lo && actualUsd <= hi;
    error_pp = hit ? 0 : round(Math.min(Math.abs(actualUsd - lo), Math.abs(actualUsd - hi)), 2);
  }
  return {
    month,
    methodology_version: methodologyVersion,
    forecast_range_pct: forecast,
    forecast_range_pct_cny: forecastCny,
    bias,
    actual_pct_usd: actualUsd,
    actual_pct_cny: actualCny,
    hit,
    error_pp,
    revision_notes: revisionNotes,
  };
}

export function trackStats(entries: TrackRecordEntry[]): TrackRecordStats {
  const closed = entries.filter((e) => e.hit != null);
  if (!closed.length) {
    return { n_closed: 0, hit_rate: null, mean_abs_error_pp: null, bias_hit_rate: null };
  }
  const hit_rate = round(closed.filter((e) => e.hit).length / closed.length, 2);
  const errs = closed.map((e) => e.error_pp).filter((x): x is number => x != null);
  const mae = errs.length ? round(errs.reduce((a, b) => a + Math.abs(b), 0) / errs.length, 2) : null;
  const biasClosed = closed.filter((e) => e.actual_pct_usd != null);
  const biasHits = biasClosed.filter((e) => realizedBias(e.actual_pct_usd!) === e.bias).length;
  const bias_hit_rate = biasClosed.length ? round(biasHits / biasClosed.length, 2) : null;
  return { n_closed: closed.length, hit_rate, mean_abs_error_pp: mae, bias_hit_rate };
}
