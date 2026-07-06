/**
 * Seasonality matrix — REAL data, deterministic.
 * Pulls CBR daily history for USD and CNY since 2013 and computes month-over-month
 * (close-to-close) % returns (year x month) for the dashboard heatmap.
 *
 * Positive return = ruble weaker (FX up) that month.
 *
 * CLOSE-TO-CLOSE, done right: CBR's official rate carries an EFFECTIVE DATE that is
 * the day AFTER the trading session it reflects, and rates are published on business
 * days only (weekend/holiday values are carried forward). So the correct "close of
 * month M" is the rate effective on the 1st of month M+1 — that rate reflects M's
 * last trading day. Taking the last record dated within M would use the second-to-last
 * trading day and bias every month's return (historically ~+0.5pp for July).
 */
import { fetchDynamics, VAL, type DynPoint } from '../fetch/cbr.ts';
import { round, nowISO, prevMonth, nextMonth } from '../lib/util.ts';

export interface SeasoMatrix {
  years: number[];
  returns: Record<string, (number | null)[]>; // "YYYY" -> [Jan..Dec] % change
  avg_by_month: (number | null)[];
  pos_share_by_month: (number | null)[];
}

export interface SeasonalityFile {
  generated_at: string;
  source: string;
  method: string;
  start: string;
  usd: SeasoMatrix;
  cny: SeasoMatrix;
}

const EMPTY: SeasoMatrix = {
  years: [],
  returns: {},
  avg_by_month: Array(12).fill(null),
  pos_share_by_month: Array(12).fill(null),
};

export function computeMatrix(points: DynPoint[]): SeasoMatrix {
  const sorted = points
    .filter((p) => Number.isFinite(p.value))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return { ...EMPTY, avg_by_month: Array(12).fill(null), pos_share_by_month: Array(12).fill(null) };

  // Forward-fill the official rate to every calendar day (step function: CBR carries
  // the last value over weekends/holidays).
  const byDate = new Map(sorted.map((p) => [p.date, p.value]));
  const toDate = (iso: string) => new Date(iso + 'T00:00:00Z');
  const filled = new Map<string, number>();
  const lastRecISO = sorted[sorted.length - 1].date;
  let last = sorted[0].value;
  for (let d = toDate(sorted[0].date); d <= toDate(lastRecISO); d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (byDate.has(iso)) last = byDate.get(iso)!;
    filled.set(iso, last);
  }

  // Close of month M = rate effective on the 1st of month M+1 (reflects M's last trading
  // day). Returns null when month M+1 hasn't started in our data — i.e. the still-open
  // current month is EXCLUDED, so a half-finished month never pollutes the averages.
  const monthClose = (m: string): number | null => {
    const at = `${nextMonth(m)}-01`;
    return filled.has(at) ? filled.get(at)! : null;
  };

  const firstM = sorted[0].date.slice(0, 7);
  const lastM = lastRecISO.slice(0, 7);
  const returns: Record<string, (number | null)[]> = {};
  for (let m = firstM; m <= lastM; m = nextMonth(m)) {
    const cur = monthClose(m);
    const prev = monthClose(prevMonth(m));
    if (cur == null || prev == null || prev === 0) continue;
    const [y, mo] = m.split('-').map(Number);
    (returns[String(y)] ??= Array(12).fill(null))[mo - 1] = round((cur / prev - 1) * 100, 2);
  }

  const years = Object.keys(returns).map(Number).sort((a, b) => a - b);
  const avg: (number | null)[] = Array(12).fill(null);
  const pos: (number | null)[] = Array(12).fill(null);
  for (let mo = 0; mo < 12; mo++) {
    const vals = years
      .map((y) => returns[String(y)][mo])
      .filter((x): x is number => x != null);
    if (vals.length) {
      avg[mo] = round(vals.reduce((a, b) => a + b, 0) / vals.length, 2);
      pos[mo] = round(vals.filter((v) => v > 0).length / vals.length, 2);
    }
  }
  return { years, returns, avg_by_month: avg, pos_share_by_month: pos };
}

export async function buildSeasonality(): Promise<SeasonalityFile> {
  const from = new Date(Date.UTC(2013, 0, 1));
  const to = new Date();
  const [usd, cny] = await Promise.all([
    fetchDynamics(VAL.USD, from, to),
    fetchDynamics(VAL.CNY, from, to),
  ]);
  return {
    generated_at: nowISO(),
    source: 'ЦБ РФ, XML_dynamic (официальные курсы USD/RUB, CNY/RUB)',
    method: 'close-to-close: доходность = курс на конец месяца / курс на конец пред. месяца − 1. Конец месяца = курс, эффективный на 1-е число следующего (отражает последний торговый день).',
    start: '2013-01',
    usd: computeMatrix(usd),
    cny: computeMatrix(cny),
  };
}
