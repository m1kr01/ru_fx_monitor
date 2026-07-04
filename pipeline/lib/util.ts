import type { Range } from './types.ts';

// ---- numeric ----
export function round(n: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

/** Parse Russian-formatted numbers: "1 234,56" -> 1234.56 */
export function parseRuNumber(s: string): number {
  return Number(String(s).replace(/ /g, '').replace(/\s/g, '').replace(',', '.'));
}

// ---- range (interval) arithmetic ----
export const zeroRange = (): Range => ({ low: 0, base: 0, high: 0 });

export function addRange(a: Range, b: Range): Range {
  return { low: a.low + b.low, base: a.base + b.base, high: a.high + b.high };
}

export function sumRanges(rs: Range[]): Range {
  return rs.reduce(addRange, zeroRange());
}

export function roundRange(r: Range, dp = 1): Range {
  return { low: round(r.low, dp), base: round(r.base, dp), high: round(r.high, dp) };
}

/**
 * net = supply - demand, with proper interval subtraction:
 * net is most negative when supply is lowest and demand is highest.
 */
export function netRange(supply: Range, demand: Range): Range {
  return {
    low: supply.low - demand.high,
    base: supply.base - demand.base,
    high: supply.high - demand.low,
  };
}

// ---- month helpers (YYYY-MM) ----
export function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1, 1));
  d.setUTCMonth(d.getUTCMonth() + delta);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export const prevMonth = (m: string) => shiftMonth(m, -1);
export const nextMonth = (m: string) => shiftMonth(m, 1);

const RU_MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
];
export function monthLabelRu(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return `${RU_MONTHS[mo - 1]} ${y}`;
}

/** CBR date format dd/mm/yyyy */
export function cbrDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

export function nowISO(): string {
  return new Date().toISOString();
}

// ---- logging ----
export function log(scope: string, msg: string): void {
  console.log(`[${scope}] ${msg}`);
}
export function warn(scope: string, msg: string): void {
  console.warn(`[${scope}] ⚠ ${msg}`);
}
