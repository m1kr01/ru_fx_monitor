/**
 * Deterministic ledger aggregation + verdict cross-check.
 * The LLM (research layer) authors factors + verdict text; this layer is the
 * numeric source of truth: it recomputes totals and independently derives a
 * mechanical bias from net flow, then checks it against the stated verdict.
 */
import type { Factor, Totals, ModelCrossCheck, Bias } from '../lib/types.ts';
import { sumRanges, netRange, roundRange, round } from '../lib/util.ts';

/**
 * A factor contributes to the EFFECTIVE flow (the number that drives the verdict)
 * only if it carries a real FX flow. Replacement bonds paying in RUB, refinanced
 * issues, etc. are real_flow:false and stay out of the effective total.
 * (verified:false factors still count but are flagged — see cross-check notes.)
 */
const isEffective = (f: Factor): boolean => f.fx_relevance?.real_flow === true;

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

const FLAT_THRESHOLD = 0.05; // |net| below 5% of gross two-sided flow => flat

/** Sign of net flow -> mechanical bias. net = supply - demand (RUB bn). */
export function biasFromNet(netBase: number, gross: number): Bias {
  const ratio = gross > 0 ? Math.abs(netBase) / gross : 0;
  if (ratio < FLAT_THRESHOLD) return 'flat';
  return netBase < 0 ? 'fx_up' : 'rub_up'; // demand>supply => FX up
}

export function computeCrossCheck(
  factors: Factor[],
  totals: Totals,
  verdictBias: Bias,
): ModelCrossCheck {
  const gross = totals.supply_bn.base + totals.demand_bn.base;
  const netBase = totals.net_bn.base;
  const suggested = biasFromNet(netBase, gross);
  const imbalance = gross > 0 ? round(Math.abs(netBase) / gross, 3) : 0;

  const effective = factors.filter(isEffective);
  const nominalOnly = factors.length - effective.length;
  const unverifiedEff = effective.filter((f) => !f.verified);
  const unverifiedGross = sumRanges(unverifiedEff.map((f) => f.amount_rub_bn)).base;
  const effGross = sumRanges(effective.map((f) => f.amount_rub_bn)).base;

  const notes: string[] = [];
  if (suggested !== verdictBias) {
    notes.push(
      `Механический байес по нетто-потоку (${suggested}) расходится с вердиктом (${verdictBias}) — ` +
        `значит вердикт опирается на факторы вне леджера (сезонность, ставка, ожидания). Проверь обоснование.`,
    );
  }
  if (effGross > 0 && unverifiedGross / effGross > 0.3) {
    notes.push(
      `Более 30% эффективного потока держится на неверифицированных факторах — уверенность занижена не зря.`,
    );
  }
  if (nominalOnly > 0) {
    notes.push(`${nominalOnly} фактор(ов) помечены как «номинальные» (real_flow:false) и не учтены в net.`);
  }

  return {
    net_base_bn: round(netBase, 1),
    net_low_bn: round(totals.net_bn.low, 1),
    net_high_bn: round(totals.net_bn.high, 1),
    suggested_bias: suggested,
    imbalance_ratio: imbalance,
    agrees_with_verdict: suggested === verdictBias,
    counted_factors: effective.length,
    nominal_only_factors: nominalOnly,
    notes,
  };
}
