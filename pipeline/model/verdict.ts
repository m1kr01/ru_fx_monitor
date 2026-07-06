/**
 * MECHANICAL verdict — no judgement, only documented rules (docs/methodology.html).
 *
 *   bias:  net = supply − demand (real_flow only, base scenario)
 *          dead zone = DEAD_ZONE_GROSS_SHARE × gross;  |net| < dz → flat
 *          net < −dz → fx_up;  net > +dz → rub_up
 *   range: 25–75% quantiles (type-7) of same-calendar-month close-to-close returns
 *          from CBR history (data/seasonality.json), per currency, with n shown.
 *          v1 condition = season only; net-sign conditioning requires an archive of
 *          ledgers (n≥8) that does not exist yet — recorded as a methodology limit.
 *   fact_coverage: Σ base(reported+derived, real_flow) / Σ base(real_flow).
 *          A data-quality share, NOT a probability.
 */
import type { Factor, Totals, Verdict, Bias, Basis } from '../lib/types.ts';
import type { SeasonalityFile } from './seasonality.ts';
import { round } from '../lib/util.ts';

export const DEAD_ZONE_GROSS_SHARE = 0.05;

/** Linear-interpolation quantile (R type-7) on a sorted copy. */
export function quantile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function biasFromNet(netBase: number, deadZone: number): Bias {
  if (Math.abs(netBase) < deadZone) return 'flat';
  return netBase < 0 ? 'fx_up' : 'rub_up';
}

function monthReturns(matrix: SeasonalityFile['usd'], monthIdx0: number): { values: number[]; years: number[] } {
  const values: number[] = [];
  const years: number[] = [];
  for (const y of matrix.years) {
    const v = matrix.returns[String(y)]?.[monthIdx0];
    if (v != null) {
      values.push(v);
      years.push(y);
    }
  }
  return { values, years };
}

const isReal = (f: Factor) => f.fx_relevance?.real_flow === true;

export function computeVerdict(
  factors: Factor[],
  totals: Totals,
  seaso: SeasonalityFile,
  monthKey: string, // YYYY-MM
  methodologyVersion: number,
): Verdict {
  const gross = totals.supply_bn.base + totals.demand_bn.base;
  const net = totals.net_bn.base;
  const deadZone = round(DEAD_ZONE_GROSS_SHARE * gross, 0);
  const bias = biasFromNet(net, deadZone);

  const monthIdx = parseInt(monthKey.split('-')[1], 10) - 1;
  const { values: usdRet, years: usdYears } = monthReturns(seaso.usd, monthIdx);
  const { values: cnyRet, years: cnyYears } = monthReturns(seaso.cny, monthIdx);
  if (!usdRet.length || !cnyRet.length) {
    throw new Error('Пустая сезонная выборка — запусти `npm run seasonality` перед build');
  }
  const rng = (vals: number[]): [number, number] => [
    round(quantile(vals, 0.25), 1),
    round(quantile(vals, 0.75), 1),
  ];

  // fact coverage over gross real flow
  const real = factors.filter(isReal);
  const sumBy = (basis: Basis) =>
    real.filter((f) => f.basis === basis).reduce((s, f) => s + f.amount_rub_bn.base, 0);
  const grossReal = real.reduce((s, f) => s + f.amount_rub_bn.base, 0);
  const share = (x: number) => (grossReal > 0 ? round(x / grossReal, 3) : 0);
  const covReported = share(sumBy('reported'));
  const covDerived = share(sumBy('derived'));
  const covEstimated = share(sumBy('estimated'));

  const top = [...real]
    .sort((a, b) => b.amount_rub_bn.base - a.amount_rub_bn.base)
    .slice(0, 5)
    .map((f) => ({ id: f.id, name: f.name, side: f.side, base_bn: round(f.amount_rub_bn.base, 1) }));

  const cmp = net < 0 ? `< −${deadZone}` : net > 0 ? `> +${deadZone}` : `внутри ±${deadZone}`;
  const rule =
    bias === 'flat'
      ? `|net| = ${Math.abs(round(net, 0))} < ${deadZone} (мёртвая зона = ${DEAD_ZONE_GROSS_SHARE * 100}% валового потока ${round(gross, 0)}) → flat`
      : `net = ${round(net, 0)} ${cmp} (мёртвая зона = ${DEAD_ZONE_GROSS_SHARE * 100}% валового потока ${round(gross, 0)}) → ${bias}`;

  const firstYear = Math.min(usdYears[0], cnyYears[0]);
  const lastYear = Math.max(usdYears[usdYears.length - 1], cnyYears[cnyYears.length - 1]);

  return {
    methodology_version: methodologyVersion,
    bias,
    rule,
    net_bn: round(net, 0),
    dead_zone_bn: deadZone,
    range_pct: { usd: rng(usdRet), cny: rng(cnyRet) },
    n: { usd: usdRet.length, cny: cnyRet.length },
    sample: `календарный месяц №${monthIdx + 1}, ${firstYear}–${lastYear}, close-to-close по курсам ЦБ`,
    fact_coverage: round(covReported + covDerived, 3),
    coverage_breakdown: { reported: covReported, derived: covDerived, estimated: covEstimated },
    top_contributors: top,
  };
}
