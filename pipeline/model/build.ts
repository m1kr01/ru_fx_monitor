/**
 * buildMonth — deterministic recompute for one month, data-only mode:
 *   1. validate factors schema (basis fields) — fail on violations
 *   2. recompute totals from factors (source of truth)
 *   3. compute the MECHANICAL verdict (rules in docs/methodology.html)
 *   4. regenerate the data-note from data (code-generated, no narrative)
 *   5. run the objectivity linter over notes/dashboard/data texts — fail on hits
 */
import type { FactorsFile } from '../lib/types.ts';
import type { SeasonalityFile } from './seasonality.ts';
import { factorsPath, SEASONALITY_JSON } from '../lib/paths.ts';
import { readJSON, writeJSON, fileExists } from '../lib/io.ts';
import { nowISO, log } from '../lib/util.ts';
import { computeTotals } from './ledger.ts';
import { computeVerdict } from './verdict.ts';
import { validateFactorsFile } from './validate.ts';
import { writeNote } from './note.ts';
import { lintAll, formatViolations } from './lint.ts';

export function buildMonth(month: string): FactorsFile {
  const path = factorsPath(month);
  if (!fileExists(path)) {
    throw new Error(`Нет файла факторов data/factors/${month}.json — сначала запусти /monthly ${month}`);
  }
  if (!fileExists(SEASONALITY_JSON)) {
    throw new Error('Нет data/seasonality.json — сначала `npm run seasonality`');
  }

  const file = readJSON<FactorsFile>(path);

  // 1. schema validation
  const errors = validateFactorsFile(file);
  if (errors.length) {
    throw new Error(`Схема факторов ${month} не прошла валидацию (${errors.length}):\n  - ${errors.join('\n  - ')}`);
  }

  // 2–3. totals + mechanical verdict
  const seaso = readJSON<SeasonalityFile>(SEASONALITY_JSON);
  file.totals = computeTotals(file.factors);
  file.verdict = computeVerdict(file.factors, file.totals, seaso, month, file.methodology_version);
  file.generated_at = nowISO();
  writeJSON(path, file);

  // 4. regenerate the data-note from data
  const notePathOut = writeNote(file);

  // 5. objectivity linter
  const violations = lintAll();
  if (violations.length) {
    throw new Error(
      `Линтер объективности: ${violations.length} наход(ок) — сборка остановлена:\n${formatViolations(violations)}`,
    );
  }

  const v = file.verdict;
  log('build', `${month}: net ${v.net_bn} млрд ₽ · ${v.rule}`);
  log(
    'build',
    `${month}: диапазон USD [${v.range_pct.usd}]% (n=${v.n.usd}), CNY [${v.range_pct.cny}]% (n=${v.n.cny}) · покрытие фактами ${Math.round(v.fact_coverage * 100)}%`,
  );
  log('build', `${month}: нота ${notePathOut} · линтер чист`);
  return file;
}
