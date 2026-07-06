/**
 * Render layer — deterministic. Copies data/*.json (+ factors, notes) into docs/
 * so GitHub Pages can serve everything from /docs, and builds the dashboard's
 * index.json (month list) and summary.json (current-month hero payload).
 */
import { resolve } from 'node:path';
import type { FactorsFile, TrackRecordEntry } from './lib/types.ts';
import {
  DATA_DIR,
  FACTORS_DIR,
  NOTES_DIR,
  DOCS_DATA_DIR,
  DOCS_NOTES_DIR,
  TRACK_RECORD_JSON,
  factorsPath,
} from './lib/paths.ts';
import {
  listFiles,
  copyInto,
  writeJSON,
  readJSON,
  readJSONor,
  fileExists,
} from './lib/io.ts';
import { nowISO, log } from './lib/util.ts';
import { trackStats } from './model/track.ts';

const TOP_LEVEL = [
  'latest.json',
  'calendar.json',
  'seasonality.json',
  'track_record.json',
  'config.json',
  'hist_base.json',
  'minfin_ops.json',
  'fx_sale_periods.json',
  'lint_rules.json',
];

export function render(): void {
  // 1) copy top-level data files that exist
  for (const f of TOP_LEVEL) {
    const src = resolve(DATA_DIR, f);
    if (fileExists(src)) copyInto(src, DOCS_DATA_DIR);
  }

  // 2) copy per-month factor files
  const factorFiles = listFiles(FACTORS_DIR, '.json');
  for (const f of factorFiles) copyInto(resolve(FACTORS_DIR, f), resolve(DOCS_DATA_DIR, 'factors'));

  // 3) copy notes archive
  const noteFiles = listFiles(NOTES_DIR, '.html');
  for (const f of noteFiles) copyInto(resolve(NOTES_DIR, f), DOCS_NOTES_DIR);

  // 4) index.json — month list + current month + notes + currencies
  const months = factorFiles.map((f) => f.replace('.json', '')).sort();
  const current = months[months.length - 1] ?? null;
  const noteMonths = noteFiles.map((f) => f.replace('.html', '')).sort();
  const currencies = current
    ? readJSONor<FactorsFile>(factorsPath(current), {} as FactorsFile).currencies ?? ['USD', 'CNY']
    : ['USD', 'CNY'];

  writeJSON(resolve(DOCS_DATA_DIR, 'index.json'), {
    generated_at: nowISO(),
    current_month: current,
    months,
    notes: noteMonths,
    currencies,
  });

  // 5) summary.json — hero payload for the current month
  const track = readJSONor<TrackRecordEntry[]>(TRACK_RECORD_JSON, []);
  const summary: Record<string, unknown> = {
    generated_at: nowISO(),
    current_month: current,
    track_stats: trackStats(track),
  };
  if (current) {
    const cur = readJSON<FactorsFile>(factorsPath(current));
    summary.verdict = cur.verdict;
    summary.totals = cur.totals;
    summary.methodology_version = cur.methodology_version;
  }
  writeJSON(resolve(DOCS_DATA_DIR, 'summary.json'), summary);

  log('render', `docs/data готов: ${months.length} мес., текущий ${current ?? '—'}, нот ${noteMonths.length}`);
}
