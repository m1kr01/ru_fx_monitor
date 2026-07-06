/**
 * Deterministic ledger aggregation.
 * The research layer authors factors (facts with basis); this layer is the numeric
 * source of truth: totals are recomputed from factors on every build. The verdict
 * is produced separately and mechanically (see verdict.ts + docs/methodology.html).
 */
import type { Factor, Totals } from '../lib/types.ts';
import { sumRanges, netRange, roundRange } from '../lib/util.ts';

/**
 * A factor contributes to the EFFECTIVE flow only if it carries a real FX flow.
 * Replacement bonds paying in RUB, refinanced issues, etc. are real_flow:false and
 * stay out of net — shown grey ("номинально") on the dashboard.
 */
export const isEffective = (f: Factor): boolean => f.fx_relevance?.real_flow === true;

export function computeTotals(factors: Factor[]): Totals {
  const demand = factors.filter((f) => f.side === 'demand');
  const supply = factors.filter((f) => f.side === 'supply');

  const demandEff = sumRanges(demand.filter(isEffective).map((f) => f.amount_rub_bn));
  const supplyEff = sumRanges(supply.filter(isEffective).map((f) => f.amount_rub_bn));
  const demandNom = sumRanges(demand.map((f) => f.amount_rub_bn));
  const supplyNom = sumRanges(supply.map((f) => f.amount_rub_bn));

  return {
    demand_bn: roundRange(demandEff),
    supply_bn: roundRange(supplyEff),
    net_bn: roundRange(netRange(supplyEff, demandEff)),
    demand_nominal_bn: roundRange(demandNom),
    supply_nominal_bn: roundRange(supplyNom),
  };
}
