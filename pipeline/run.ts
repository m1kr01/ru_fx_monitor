/**
 * CLI dispatcher — the deterministic pipeline's single entrypoint.
 *
 *   npm run daily            fetch public data -> data/latest.json -> render   (CI cron)
 *   npm run fetch            fetch only
 *   npm run build [YYYY-MM]  recompute a month's ledger -> render  (default: latest month)
 *   npm run render           re-copy data -> docs/data
 *   npm run seasonality      rebuild seasonality.json from CBR history -> render
 *   npm run history          rebuild hist_base.json (tax window, conditional tables) -> render
 *   tsx pipeline/run.ts close YYYY-MM   score a month vs actuals -> track_record.json
 */
import { resolve } from 'node:path';
import type { FactorsFile, TrackRecordEntry } from './lib/types.ts';
import {
  LATEST_JSON,
  SEASONALITY_JSON,
  TRACK_RECORD_JSON,
  FACTORS_DIR,
  DATA_DIR,
  factorsPath,
} from './lib/paths.ts';
import { writeJSON, readJSON, readJSONor, listFiles } from './lib/io.ts';
import { log, warn } from './lib/util.ts';
import { fetchLatest } from './fetch/index.ts';
import { buildMonth } from './model/build.ts';
import { buildSeasonality } from './model/seasonality.ts';
import { buildHistBase } from './model/history.ts';
import { computeActualReturns, buildEntry } from './model/track.ts';
import { render } from './render.ts';

function currentMonth(): string | null {
  const months = listFiles(FACTORS_DIR, '.json').map((f) => f.replace('.json', '')).sort();
  return months[months.length - 1] ?? null;
}

async function closeMonth(month: string | undefined): Promise<void> {
  if (!month) throw new Error('close требует аргумент YYYY-MM');
  const factors = readJSON<FactorsFile>(factorsPath(month));
  const { usd, cny } = await computeActualReturns(month);
  const entry = buildEntry(
    month,
    factors.verdict.bias,
    factors.verdict.range_pct.usd,
    usd,
    cny,
    '',
    factors.methodology_version,
    factors.verdict.range_pct.cny,
  );

  const tr = readJSONor<TrackRecordEntry[]>(TRACK_RECORD_JSON, []);
  const idx = tr.findIndex((e) => e.month === month);
  if (idx >= 0) {
    entry.revision_notes = tr[idx].revision_notes; // preserve LLM qualitative notes
    tr[idx] = entry;
  } else {
    tr.push(entry);
  }
  tr.sort((a, b) => a.month.localeCompare(b.month));
  writeJSON(TRACK_RECORD_JSON, tr);
  render();
  log('close', `${month}: факт USD ${usd}% / CNY ${cny}% · hit=${entry.hit} · ошибка=${entry.error_pp}pp`);
}

function usage(): void {
  console.log(
    [
      'RU-FX Monitor — детерминированный пайплайн',
      'Команды:',
      '  daily            fetch + render (для CI cron)',
      '  fetch            только fetch -> data/latest.json',
      '  build [YYYY-MM]  пересчёт леджера месяца + render',
      '  render           копирование data -> docs/data',
      '  seasonality      пересборка сезонности из истории ЦБ',
      '  history          пересборка исторической базы (hist_base.json)',
      '  close YYYY-MM    закрыть месяц фактом (трек-рекорд)',
    ].join('\n'),
  );
}

async function main(): Promise<void> {
  const [cmd, arg] = process.argv.slice(2);
  switch (cmd) {
    case 'fetch': {
      const latest = await fetchLatest();
      writeJSON(LATEST_JSON, latest);
      break;
    }
    case 'daily': {
      const latest = await fetchLatest();
      writeJSON(LATEST_JSON, latest);
      render();
      break;
    }
    case 'build': {
      const m = arg ?? currentMonth();
      if (!m) {
        warn('build', 'нет ни одного data/factors/YYYY-MM.json — нечего собирать');
        break;
      }
      buildMonth(m);
      render();
      break;
    }
    case 'render':
      render();
      break;
    case 'seasonality': {
      const s = await buildSeasonality();
      writeJSON(SEASONALITY_JSON, s);
      log('seasonality', `USD лет: ${s.usd.years.length}, CNY лет: ${s.cny.years.length}`);
      render();
      break;
    }
    case 'history': {
      const h = await buildHistBase();
      writeJSON(resolve(DATA_DIR, 'hist_base.json'), h);
      log(
        'history',
        `налоговое окно USD: n=${h.tax_window.usd.window.n} · Минфин buy/sell/pause: ${h.minfin_ops.usd.buy.n}/${h.minfin_ops.usd.sell.n}/${h.minfin_ops.usd.pause.n} · указ да/нет: ${h.fx_sale.usd.active.n}/${h.fx_sale.usd.inactive.n}`,
      );
      render();
      break;
    }
    case 'close':
      await closeMonth(arg);
      break;
    default:
      usage();
  }
}

main().catch((e) => {
  console.error(`[fatal] ${(e as Error).stack ?? e}`);
  process.exit(1);
});
