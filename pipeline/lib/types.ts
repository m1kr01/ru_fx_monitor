// ---- Shared data contracts (mirror CLAUDE.md "СХЕМЫ ДАННЫХ") ----

export interface Range {
  low: number;
  base: number;
  high: number;
}

export type Side = 'demand' | 'supply';

export type Category =
  | 'import'
  | 'bond_redemption'
  | 'loan_repayment'
  | 'tourism'
  | 'retail'
  | 'speculative'
  | 'minfin_cbr'
  | 'export'
  | 'tax'
  | 'carry'
  | 'one_off';

export interface Source {
  url: string;
  what: string;
}

export interface FxRelevance {
  real_flow: boolean;
  note: string;
}

export interface Factor {
  id: string;
  side: Side;
  category: Category;
  name: string;
  amount_rub_bn: Range;
  timing: string;
  fx_relevance: FxRelevance;
  confidence: number;
  sources: Source[];
  verified: boolean;
}

export type Bias = 'fx_up' | 'flat' | 'rub_up';

export interface CurrencyVerdict {
  bias: Bias;
  range_pct: [number, number];
}

export interface Verdict {
  bias: Bias;
  range_pct: [number, number];
  confidence: number;
  intramonth: string;
  switches: string[];
  thesis: string;
  antithesis: string;
  by_currency?: {
    usd?: CurrencyVerdict;
    cny?: CurrencyVerdict;
  };
}

export interface Totals {
  demand_bn: Range;
  supply_bn: Range;
  net_bn: Range;
  /** Nominal totals INCLUDING non-real-flow / unverified factors (shown grey). */
  demand_nominal_bn: Range;
  supply_nominal_bn: Range;
}

/** Deterministic cross-check the model computes from the ledger, independent of the LLM verdict. */
export interface ModelCrossCheck {
  net_base_bn: number;
  net_low_bn: number;
  net_high_bn: number;
  /** Sign of net flow mapped to a mechanical bias suggestion. */
  suggested_bias: Bias;
  /** |net| as share of gross two-sided flow — a crude "conviction" proxy 0..1. */
  imbalance_ratio: number;
  agrees_with_verdict: boolean;
  counted_factors: number;
  nominal_only_factors: number;
  notes: string[];
}

export interface FactorsFile {
  month: string;
  generated_at: string;
  currencies: string[];
  factors: Factor[];
  totals: Totals;
  verdict: Verdict;
  model?: ModelCrossCheck;
}

export interface TrackRecordEntry {
  month: string;
  forecast_range_pct: [number, number];
  bias: Bias;
  actual_pct_usd: number | null;
  actual_pct_cny: number | null;
  hit: boolean | null;
  error_pp: number | null;
  revision_notes: string;
}

export interface TrackRecordStats {
  n_closed: number;
  hit_rate: number | null;
  mean_abs_error_pp: number | null;
  bias_hit_rate: number | null;
}
