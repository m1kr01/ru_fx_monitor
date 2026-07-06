/**
 * Historical base — every number computed by code from CBR history + reported datasets.
 * Output: data/hist_base.json (rendered on the dashboard and in monthly notes).
 * No worded conclusions — tables of numbers with n, median, quartiles, positive share.
 *
 *   tax_window   — daily returns inside the tax window vs the rest of the month.
 *                  Daily return is attributed to the rate's EFFECTIVE date; CBR stamps
 *                  the rate the day after the session, so effective dates 25–29
 *                  correspond to trading days 24–28 (ЕНП = 28th).
 *   minfin_ops   — monthly close-to-close returns grouped by the sign of Minfin
 *                  budget-rule operations that month (reported dataset data/minfin_ops.json).
 *   fx_sale      — monthly returns grouped by mandatory-FX-sale decree in force / not
 *                  (reported dataset data/fx_sale_periods.json).
 *   small_moves  — share of months with |return| below thresholds (dead-zone reference).
 *
 * Groups with n < 8 are flagged low_n («мало данных»).
 */
import { resolve } from 'node:path';
import { fetchDynamics, VAL, type DynPoint } from '../fetch/cbr.ts';
import { DATA_DIR, SEASONALITY_JSON } from '../lib/paths.ts';
import { readJSON, fileExists } from '../lib/io.ts';
import { round, nowISO } from '../lib/util.ts';
import { quantile } from './verdict.ts';
import type { SeasonalityFile, SeasoMatrix } from './seasonality.ts';

export const LOW_N_THRESHOLD = 8;

export interface GroupStats {
  n: number;
  median_pct: number | null;
  q25_pct: number | null;
  q75_pct: number | null;
  pos_share: number | null;
  low_n: boolean;
}

function groupStats(values: number[]): GroupStats {
  if (!values.length) return { n: 0, median_pct: null, q25_pct: null, q75_pct: null, pos_share: null, low_n: true };
  return {
    n: values.length,
    median_pct: round(quantile(values, 0.5), 2),
    q25_pct: round(quantile(values, 0.25), 2),
    q75_pct: round(quantile(values, 0.75), 2),
    pos_share: round(values.filter((v) => v > 0).length / values.length, 2),
    low_n: values.length < LOW_N_THRESHOLD,
  };
}

// ---- tax window (daily data) ----

interface TaxWindowSide {
  window: GroupStats;
  rest: GroupStats;
}

function taxWindow(points: DynPoint[]): TaxWindowSide {
  const sorted = points.filter((p) => Number.isFinite(p.value)).sort((a, b) => a.date.localeCompare(b.date));
  const win: number[] = [];
  const rest: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const r = (sorted[i].value / sorted[i - 1].value - 1) * 100;
    const day = Number(sorted[i].date.slice(8, 10));
    (day >= 25 && day <= 29 ? win : rest).push(r);
  }
  return { window: groupStats(win), rest: groupStats(rest) };
}

// ---- monthly returns from the seasonality matrix ----

function monthlyReturns(matrix: SeasoMatrix): Map<string, number> {
  const out = new Map<string, number>();
  for (const y of matrix.years) {
    const row = matrix.returns[String(y)];
    row?.forEach((v, i) => {
      if (v != null) out.set(`${y}-${String(i + 1).padStart(2, '0')}`, v);
    });
  }
  return out;
}

// ---- datasets ----

interface MinfinOpsFile {
  version: number;
  note: string;
  months: Array<{ month: string; action: 'buy' | 'sell' | 'pause'; rub_bn_per_day: number | null; source_url: string; published_at: string | null }>;
}

interface FxSalePeriodsFile {
  version: number;
  note: string;
  periods: Array<{ from: string; to: string | null; active: boolean; source_url: string; what: string }>;
}

function monthActive(month: string, periods: FxSalePeriodsFile['periods']): boolean {
  // month is "active" if ≥15 days of it fall inside an active period
  const [y, m] = month.split('-').map(Number);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let activeDays = 0;
  for (let d = 1; d <= daysIn; d++) {
    const iso = `${month}-${String(d).padStart(2, '0')}`;
    for (const p of periods) {
      if (p.active && iso >= p.from && (p.to == null || iso <= p.to)) {
        activeDays++;
        break;
      }
    }
  }
  return activeDays >= 15;
}

// ---- main ----

export async function buildHistBase() {
  if (!fileExists(SEASONALITY_JSON)) {
    throw new Error('Нет data/seasonality.json — сначала `npm run seasonality`');
  }
  const seaso = readJSON<SeasonalityFile>(SEASONALITY_JSON);
  const minfin = readJSON<MinfinOpsFile>(resolve(DATA_DIR, 'minfin_ops.json'));
  const fxSale = readJSON<FxSalePeriodsFile>(resolve(DATA_DIR, 'fx_sale_periods.json'));

  // daily history since 2015 for the tax-window pattern
  const from = new Date(Date.UTC(2015, 0, 1));
  const to = new Date();
  const [usdDaily, cnyDaily] = await Promise.all([
    fetchDynamics(VAL.USD, from, to),
    fetchDynamics(VAL.CNY, from, to),
  ]);

  const retUsd = monthlyReturns(seaso.usd);
  const retCny = monthlyReturns(seaso.cny);

  const byAction = (ret: Map<string, number>) => {
    const g: Record<'buy' | 'sell' | 'pause', number[]> = { buy: [], sell: [], pause: [] };
    for (const row of minfin.months) {
      const v = ret.get(row.month);
      if (v != null) g[row.action].push(v); // only completed months have a return
    }
    return { buy: groupStats(g.buy), sell: groupStats(g.sell), pause: groupStats(g.pause) };
  };

  const byFxSale = (ret: Map<string, number>) => {
    const act: number[] = [];
    const inact: number[] = [];
    for (const [month, v] of ret) {
      (monthActive(month, fxSale.periods) ? act : inact).push(v);
    }
    return { active: groupStats(act), inactive: groupStats(inact) };
  };

  const smallMoves = (ret: Map<string, number>) => {
    const vals = [...ret.values()];
    const share = (t: number) => round(vals.filter((v) => Math.abs(v) < t).length / vals.length, 2);
    return { n: vals.length, share_lt_1pct: share(1), share_lt_2pct: share(2) };
  };

  return {
    generated_at: nowISO(),
    methodology_version: 1,
    low_n_threshold: LOW_N_THRESHOLD,
    sources: {
      daily: 'ЦБ РФ XML_dynamic, дневные официальные курсы с 2015-01-01 (по эффективным датам)',
      monthly: 'data/seasonality.json (close-to-close, с 2013)',
      minfin_ops: 'data/minfin_ops.json (reported-датасет пресс-релизов)',
      fx_sale: 'data/fx_sale_periods.json (reported-датасет периодов действия указа)',
    },
    tax_window: {
      definition:
        'дневные изменения официального курса, отнесённые к эффективным датам 25–29 числа (≈ торговые дни 24–28; ЕНП — 28-е). Остальные дни месяца — контрольная группа. Числа — %, дневное изменение.',
      usd: taxWindow(usdDaily),
      cny: taxWindow(cnyDaily),
    },
    minfin_ops: {
      definition:
        'месячная доходность (close-to-close) в месяцы, когда Минфин по бюджетному правилу покупал / продавал валюту / операции приостановлены. Датасет месяцев — data/minfin_ops.json.',
      dataset_months: minfin.months.length,
      dataset_note: minfin.note,
      usd: byAction(retUsd),
      cny: byAction(retCny),
    },
    fx_sale: {
      definition:
        'месячная доходность при действующем / отсутствующем требовании обязательной продажи валютной выручки (месяц считается «в периоде», если ≥15 его дней внутри периода). Периоды — data/fx_sale_periods.json.',
      usd: byFxSale(retUsd),
      cny: byFxSale(retCny),
    },
    small_moves: {
      definition: 'доля завершённых месяцев с |close-to-close| ниже порога — справка для калибровки мёртвой зоны вердикта.',
      usd: smallMoves(retUsd),
      cny: smallMoves(retCny),
    },
  };
}
