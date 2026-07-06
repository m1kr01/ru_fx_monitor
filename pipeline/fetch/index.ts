/**
 * Fetch orchestrator — assembles data/latest.json from all deterministic sources.
 * Every source is best-effort (Promise.allSettled): one dead endpoint degrades a
 * single field to null with a recorded error; the pipeline never crashes.
 */
import { fetchDailyRates, fetchKeyRate, fetchRuonia } from './cbr.ts';
import { fetchCnyRubTom, fetchFutures } from './moex.ts';
import { fetchBrentLive, buildOilResult, computeUralsProxy, type OilCache, type OilResult } from './oil.ts';
import { readJSONor, writeJSON } from '../lib/io.ts';
import { CONFIG_JSON, OIL_CACHE_JSON } from '../lib/paths.ts';
import { nowISO, log } from '../lib/util.ts';

interface Config {
  urals_discount_usd: number;
  urals_discount_note: string;
  urals_discount_updated?: string;
}
const DEFAULT_CONFIG: Config = {
  urals_discount_usd: 12,
  urals_discount_note: 'дисконт-оценка (обновляется из месячных публикаций Минфина/аналитики)',
};

function pick<T>(r: PromiseSettledResult<T>, fallback: T, errors: string[], label: string): T {
  if (r.status === 'fulfilled') return r.value;
  errors.push(`${label}: ${String(r.reason?.message ?? r.reason)}`);
  return fallback;
}

/** Brent via fallback chain; on total failure, last-good cache. Never throws. */
async function resolveOil(): Promise<OilResult> {
  const cached = readJSONor<OilCache | null>(OIL_CACHE_JSON, null);
  const live = await fetchBrentLive();
  const result = buildOilResult(live, cached, Date.now());
  if (!result.from_cache && result.value != null) {
    const toCache: OilCache = {
      value: result.value,
      date: result.date,
      source: result.source,
      oil_as_of: result.oil_as_of,
    };
    try {
      writeJSON(OIL_CACHE_JSON, toCache);
    } catch {
      /* cache write is best-effort */
    }
  }
  return result;
}

export async function fetchLatest(): Promise<Record<string, unknown>> {
  const cfg = { ...DEFAULT_CONFIG, ...readJSONor<Partial<Config>>(CONFIG_JSON, {}) };
  const errors: string[] = [];

  const [rates, key, ruonia, cnyMoex, si, cr, oil] = await Promise.allSettled([
    fetchDailyRates(),
    fetchKeyRate(),
    fetchRuonia(),
    fetchCnyRubTom(),
    fetchFutures('Si'),
    fetchFutures('CR'),
    resolveOil(),
  ]);

  const r = pick(rates, {} as Record<string, any>, errors, 'cbr.daily');
  const keyRate = pick(key, null, errors, 'cbr.keyrate');
  const ruo = pick(ruonia, null, errors, 'cbr.ruonia');
  const cnyM = pick(cnyMoex, null, errors, 'moex.cny');
  const siF = pick(si, null, errors, 'moex.si');
  const crF = pick(cr, null, errors, 'moex.cr');
  const brentQ = pick(oil, buildOilResult(null, null, Date.now()), errors, 'oil');

  const brentVal = brentQ.value;
  if (brentQ.value == null) errors.push('oil: все источники недоступны и кеша нет');
  else if (brentQ.from_cache) errors.push(`oil: источники недоступны, использован кеш (данные на ${brentQ.oil_as_of})`);

  const latest = {
    generated_at: nowISO(),
    rates: {
      usd_rub: r.USD
        ? { value: r.USD.value, date: r.USD.date, source: 'CBR', market: 'OTC', note: 'офиц. курс ЦБ по внебиржевой отчётности (с июня-2024)' }
        : null,
      eur_rub: r.EUR
        ? { value: r.EUR.value, date: r.EUR.date, source: 'CBR', market: 'OTC' }
        : null,
      cny_rub_cbr: r.CNY ? { value: r.CNY.value, date: r.CNY.date, source: 'CBR' } : null,
      cny_rub_moex: cnyM,
    },
    key_rate: keyRate ? { ...keyRate, source: 'CBR' } : null,
    money_market: { ruonia: ruo ? { ...ruo, source: 'CBR' } : null },
    oil: {
      brent: brentQ,
      urals_proxy: computeUralsProxy(brentVal, cfg.urals_discount_usd, cfg.urals_discount_note),
    },
    futures: { si: siF, cr: crF },
    meta: {
      errors,
      note: 'Детерминированный слой: курсы/ставка/нефть/OI — только из публичных API (ЦБ, MOEX, stooq). Без LLM.',
    },
  };

  log('fetch', `готово. Источников с ошибкой: ${errors.length}${errors.length ? ' → ' + errors.join('; ') : ''}`);
  return latest;
}
