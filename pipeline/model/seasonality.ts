/**
 * Seasonality matrix — REAL data, deterministic.
 * Pulls CBR daily history for USD and CNY since 2013, reduces to month-end values,
 * and computes month-over-month % returns (year x month) for the dashboard heatmap.
 *
 * Positive return = ruble weaker (FX up) that month.
 */
import { fetchDynamics, VAL, type DynPoint } from '../fetch/cbr.ts';
import { round, nowISO } from '../lib/util.ts';

export interface SeasoMatrix {
  years: number[];
  returns: Record<string, (number | null)[]>; // "YYYY" -> [Jan..Dec] % change
  avg_by_month: (number | null)[];
  pos_share_by_month: (number | null)[];
}

export interface SeasonalityFile {
  generated_at: string;
  source: string;
  start: string;
  usd: SeasoMatrix;
  cny: SeasoMatrix;
}

function computeMatrix(points: DynPoint[]): SeasoMatrix {
  // month-end value = last daily value seen in each calendar month
  const byMonth = new Map<string, number>();
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  for (const p of sorted) {
    if (!Number.isFinite(p.value)) continue;
    byMonth.set(p.date.slice(0, 7), p.value);
  }

  const months = [...byMonth.keys()].sort();
  const returns: Record<string, (number | null)[]> = {};
  for (let i = 1; i < months.length; i++) {
    const m = months[i];
    const pm = months[i - 1];
    const [y, mo] = m.split('-').map(Number);
    const v = byMonth.get(m)!;
    const pv = byMonth.get(pm)!;
    (returns[y] ??= Array(12).fill(null))[mo - 1] = round((v / pv - 1) * 100, 2);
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
    source: 'ЦБ РФ XML_dynamic — доходность месяц-к-месяцу по курсу на конец месяца',
    start: '2013-01',
    usd: computeMatrix(usd),
    cny: computeMatrix(cny),
  };
}
