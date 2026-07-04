/**
 * buildMonth — deterministic recompute for one month's ledger.
 * The research layer writes factors + verdict; this re-derives totals (source of
 * truth) and the model cross-check, then writes them back into the factors file.
 */
import type { FactorsFile } from '../lib/types.ts';
import { factorsPath } from '../lib/paths.ts';
import { readJSON, writeJSON, fileExists } from '../lib/io.ts';
import { nowISO, log } from '../lib/util.ts';
import { computeTotals } from './ledger.ts';
import { computeCrossCheck } from './ledger.ts';

export function buildMonth(month: string): FactorsFile {
  const path = factorsPath(month);
  if (!fileExists(path)) {
    throw new Error(`Нет файла факторов data/factors/${month}.json — сначала запусти /monthly ${month}`);
  }
  const file = readJSON<FactorsFile>(path);
  file.totals = computeTotals(file.factors);
  file.model = computeCrossCheck(file.factors, file.totals, file.verdict.bias);
  if (!file.generated_at) file.generated_at = nowISO();
  writeJSON(path, file);

  const cc = file.model;
  log('build', `${month}: net ${cc.net_base_bn} млрд ₽ (low ${cc.net_low_bn} / high ${cc.net_high_bn})`);
  log('build', `${month}: вердикт ${file.verdict.bias}, механический байес ${cc.suggested_bias}` +
    (cc.agrees_with_verdict ? ' — совпадают' : ' — РАСХОДЯТСЯ (см. notes)'));
  return file;
}
