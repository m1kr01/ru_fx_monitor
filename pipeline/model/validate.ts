/**
 * Schema validator for data/factors/*.json — data-only mode enforcement.
 * A run that misses required basis fields MUST fail (build throws with the list).
 *
 *   reported  -> source_url (direct primary source), published_at, summary
 *   derived   -> formula, inputs[{name, value, unit, source_url, as_of}]
 *   estimated -> method
 */
import type { Factor, FactorsFile } from '../lib/types.ts';

const BASES = ['reported', 'derived', 'estimated'] as const;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isUrl = (s: unknown): boolean => typeof s === 'string' && /^https?:\/\/\S+$/.test(s);
const nonEmpty = (s: unknown): boolean => typeof s === 'string' && s.trim().length > 0;

export function validateFactor(f: Factor): string[] {
  const e: string[] = [];
  const at = `factor "${f.id ?? '<без id>'}"`;

  if (!nonEmpty(f.id)) e.push(`${at}: пустой id`);
  if (f.side !== 'demand' && f.side !== 'supply') e.push(`${at}: side должен быть demand|supply`);
  if (!nonEmpty(f.name)) e.push(`${at}: пустой name`);
  if (!nonEmpty(f.mechanics)) e.push(`${at}: обязателен mechanics — механика потока одним предложением`);
  if (!nonEmpty(f.timing)) e.push(`${at}: пустой timing`);

  const a = f.amount_rub_bn;
  if (!a || ![a.low, a.base, a.high].every(Number.isFinite)) {
    e.push(`${at}: amount_rub_bn.{low,base,high} должны быть числами`);
  } else if (!(a.low <= a.base && a.base <= a.high)) {
    e.push(`${at}: нарушен порядок low ≤ base ≤ high (${a.low}/${a.base}/${a.high})`);
  }

  if (!f.fx_relevance || typeof f.fx_relevance.real_flow !== 'boolean' || !nonEmpty(f.fx_relevance.note)) {
    e.push(`${at}: fx_relevance.{real_flow:boolean, note} обязательны`);
  }

  if (!BASES.includes(f.basis as any)) {
    e.push(`${at}: basis обязателен: reported | derived | estimated`);
    return e; // дальше проверять нечего
  }

  if (f.basis === 'reported') {
    if (!isUrl(f.source_url)) e.push(`${at}: reported требует source_url (прямой первоисточник, http/https)`);
    if (!f.published_at || !ISO_DAY.test(f.published_at)) e.push(`${at}: reported требует published_at (YYYY-MM-DD)`);
    if (!nonEmpty(f.summary)) e.push(`${at}: reported требует summary — что именно сказано в источнике`);
  }
  if (f.basis === 'derived') {
    if (!nonEmpty(f.formula)) e.push(`${at}: derived требует formula (человекочитаемую)`);
    if (!Array.isArray(f.inputs) || f.inputs.length === 0) {
      e.push(`${at}: derived требует непустой inputs[]`);
    } else {
      f.inputs.forEach((inp, i) => {
        if (!nonEmpty(inp.name)) e.push(`${at}: inputs[${i}].name пуст`);
        if (inp.value == null || inp.value === '') e.push(`${at}: inputs[${i}].value пуст`);
        if (!nonEmpty(inp.unit)) e.push(`${at}: inputs[${i}].unit пуст`);
        if (!isUrl(inp.source_url)) e.push(`${at}: inputs[${i}].source_url не URL`);
        if (!inp.as_of || !ISO_DAY.test(inp.as_of)) e.push(`${at}: inputs[${i}].as_of не YYYY-MM-DD`);
      });
    }
  }
  if (f.basis === 'estimated') {
    if (!nonEmpty(f.method)) e.push(`${at}: estimated требует method (как получено число)`);
  }

  return e;
}

export function validateFactorsFile(file: FactorsFile): string[] {
  const errors: string[] = [];
  if (!/^\d{4}-\d{2}$/.test(file.month ?? '')) errors.push('month должен быть YYYY-MM');
  if (!Number.isInteger(file.methodology_version) || file.methodology_version < 1) {
    errors.push('methodology_version обязателен (целое ≥ 1)');
  }
  if (!Array.isArray(file.data_gaps)) {
    errors.push('data_gaps[] обязателен (пустой массив допустим, отсутствие поля — нет)');
  } else {
    file.data_gaps.forEach((g, i) => {
      if (!nonEmpty(g.what) || !nonEmpty(g.why)) errors.push(`data_gaps[${i}]: what и why обязательны`);
    });
  }
  if (!Array.isArray(file.factors) || file.factors.length === 0) {
    errors.push('factors[] пуст');
    return errors;
  }
  const ids = new Set<string>();
  for (const f of file.factors) {
    if (ids.has(f.id)) errors.push(`дубликат id "${f.id}"`);
    ids.add(f.id);
    errors.push(...validateFactor(f));
  }
  return errors;
}
