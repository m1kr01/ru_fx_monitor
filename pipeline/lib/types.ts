// ---- Shared data contracts (mirror CLAUDE.md "СХЕМЫ ДАННЫХ") ----
// Data-only mode: every ledger number carries a `basis` — reported | derived | estimated.
// The verdict is MECHANICAL (computed by code from the ledger + history), never authored.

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

export type Basis = 'reported' | 'derived' | 'estimated';

export interface Source {
  url: string;
  what: string;
}

export interface FxRelevance {
  real_flow: boolean;
  note: string;
}

export interface DerivedInput {
  name: string;
  value: number | string;
  unit: string;
  source_url: string;
  as_of: string; // YYYY-MM-DD the input value is as-of
}

export interface Factor {
  id: string;
  side: Side;
  category: Category;
  name: string;
  amount_rub_bn: Range;
  timing: string;
  fx_relevance: FxRelevance;
  /** One-sentence mechanics: how this flow hits the FX market. */
  mechanics: string;
  basis: Basis;
  // --- reported (required when basis=reported) ---
  source_url?: string; // DIRECT primary source, not an aggregator
  published_at?: string; // YYYY-MM-DD publication date of the source
  summary?: string; // what exactly the source states, paraphrased
  // --- derived (required when basis=derived) ---
  formula?: string; // human-readable formula
  inputs?: DerivedInput[];
  // --- estimated (required when basis=estimated) ---
  method?: string; // e.g. "медиана июлей 2019–2025 по платёжному балансу ЦБ"
  /** Supplementary links (aggregators allowed here, unlike source_url). */
  sources: Source[];
  verified: boolean;
}

export type Bias = 'fx_up' | 'flat' | 'rub_up';

/** Mechanical verdict — produced by pipeline/model/verdict.ts, never hand-written. */
export interface Verdict {
  methodology_version: number;
  bias: Bias;
  /** Exact rule instantiation, e.g. "net −590 < −270 (мёртвая зона 5% gross) → fx_up". */
  rule: string;
  net_bn: number;
  dead_zone_bn: number;
  /** Historical 25–75% quantiles of same-month returns, per currency. */
  range_pct: { usd: [number, number]; cny: [number, number] };
  /** Sample size behind the quantiles, per currency. */
  n: { usd: number; cny: number };
  sample: string; // e.g. "июли 2013–2025, close-to-close ЦБ"
  /** Share of gross real-flow volume with basis reported+derived. Data quality, NOT probability. */
  fact_coverage: number;
  coverage_breakdown: { reported: number; derived: number; estimated: number };
  top_contributors: Array<{ id: string; name: string; side: Side; base_bn: number }>;
}

export interface Totals {
  demand_bn: Range;
  supply_bn: Range;
  net_bn: Range;
  /** Nominal totals INCLUDING non-real-flow factors (shown grey). */
  demand_nominal_bn: Range;
  supply_nominal_bn: Range;
}

export interface DataGap {
  what: string; // what is unknown
  why: string; // why (source not published yet / paywalled / no machine-readable data)
}

export interface FactorsFile {
  month: string;
  generated_at: string;
  methodology_version: number;
  currencies: string[];
  factors: Factor[];
  /** Known unknowns of the month — filled by the research layer. */
  data_gaps: DataGap[];
  totals: Totals; // recomputed by build
  verdict: Verdict; // recomputed by build (mechanical)
}

export interface TrackRecordEntry {
  month: string;
  methodology_version: number;
  forecast_range_pct: [number, number]; // headline (USD) signed-magnitude range
  forecast_range_pct_cny?: [number, number];
  bias: Bias;
  actual_pct_usd: number | null;
  actual_pct_cny: number | null;
  hit: boolean | null;
  error_pp: number | null;
  revision_notes: string; // facts about data revisions only — no judgements
}

export interface TrackRecordStats {
  n_closed: number;
  hit_rate: number | null;
  mean_abs_error_pp: number | null;
  bias_hit_rate: number | null;
}
