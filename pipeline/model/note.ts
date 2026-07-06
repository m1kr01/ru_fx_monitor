/**
 * Data-note generator — the monthly note is produced by CODE from data files.
 * Sections: numbers digest · ledger with basis badges and sources · calendar of
 * dated events · historical base of the month · data gaps. No narrative text:
 * the LLM's only inputs are reported fields and the data_gaps list in factors JSON.
 */
import type { FactorsFile, Factor } from '../lib/types.ts';
import { LATEST_JSON, CALENDAR_JSON, notePath } from '../lib/paths.ts';
import { resolve } from 'node:path';
import { DATA_DIR } from '../lib/paths.ts';
import { readJSONor, writeText } from '../lib/io.ts';
import { monthLabelRu } from '../lib/util.ts';
import { isEffective } from './ledger.ts';

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const fmt = (v: number | null | undefined, dp = 2): string =>
  v == null || !Number.isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('ru-RU', { minimumFractionDigits: dp, maximumFractionDigits: dp });

const signed = (v: number | null | undefined, dp = 1): string =>
  v == null ? '—' : `${v > 0 ? '+' : ''}${fmt(v, dp)}`;

const BASIS_LABEL: Record<string, string> = { reported: 'ФАКТ', derived: 'РАСЧЁТ', estimated: 'ОЦЕНКА' };
const BIAS_LABEL: Record<string, string> = { fx_up: 'валюта вверх', rub_up: 'рубль вверх', flat: 'flat' };

function basisBadge(b: string): string {
  return `<span class="b b-${esc(b)}">${BASIS_LABEL[b] ?? esc(b)}</span>`;
}

function factorOrigin(f: Factor): string {
  if (f.basis === 'reported') {
    return `<a href="${esc(f.source_url)}">источник</a> · опубл. ${esc(f.published_at)} · ${esc(f.summary)}`;
  }
  if (f.basis === 'derived') {
    const inputs = (f.inputs ?? [])
      .map((i) => `${esc(i.name)} = ${esc(i.value)} ${esc(i.unit)} (<a href="${esc(i.source_url)}">ист.</a>, ${esc(i.as_of)})`)
      .join('; ');
    return `формула: ${esc(f.formula)} · входы: ${inputs}`;
  }
  return `метод: ${esc(f.method)}`;
}

function ledgerRows(factors: Factor[], side: 'demand' | 'supply'): string {
  const order: Record<string, number> = { reported: 0, derived: 1, estimated: 2 };
  const list = factors
    .filter((f) => f.side === side)
    .sort((a, b) => order[a.basis] - order[b.basis] || b.amount_rub_bn.base - a.amount_rub_bn.base);
  return list
    .map((f) => {
      const grey = !isEffective(f);
      const a = f.amount_rub_bn;
      return `<tr${grey ? ' class="grey"' : ''}>
        <td>${basisBadge(f.basis)} ${esc(f.name)}${grey ? ' · <i>номинально: ' + esc(f.fx_relevance.note) + '</i>' : ''}
          <div class="src">${esc(f.mechanics)}<br>${factorOrigin(f)}</div></td>
        <td class="num">${fmt(a.base, 1)}<br><span class="rng">${fmt(a.low, 0)}–${fmt(a.high, 0)}</span></td>
      </tr>`;
    })
    .join('\n');
}

function groupRow(label: string, g: any): string {
  if (!g || g.n === 0) return `<tr><td>${esc(label)}</td><td class="num">0</td><td class="num" colspan="4">нет наблюдений</td></tr>`;
  return `<tr><td>${esc(label)}${g.low_n ? ' <span class="lown">мало данных (n&lt;8)</span>' : ''}</td>
    <td class="num">${g.n}</td><td class="num">${signed(g.median_pct, 2)}</td>
    <td class="num">[${signed(g.q25_pct, 2)}; ${signed(g.q75_pct, 2)}]</td>
    <td class="num">${g.pos_share == null ? '—' : Math.round(g.pos_share * 100) + '%'}</td></tr>`;
}

export function generateNote(file: FactorsFile): string {
  const month = file.month;
  const latest = readJSONor<any>(LATEST_JSON, {});
  const calendar = readJSONor<any>(CALENDAR_JSON, { events: [] });
  const hist = readJSONor<any>(resolve(DATA_DIR, 'hist_base.json'), null);
  const v = file.verdict;
  const t = file.totals;
  const monthIdx = parseInt(month.split('-')[1], 10) - 1;

  const events = (calendar.month === month ? calendar.events ?? [] : []).slice()
    .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));

  const cov = Math.round((v?.fact_coverage ?? 0) * 100);
  const cb = v?.coverage_breakdown ?? { reported: 0, derived: 0, estimated: 0 };

  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>RU-FX дата-нота · ${esc(monthLabelRu(month))}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
<style>
:root{--bg:#EFF1EE;--paper:#FFF;--ink:#15202A;--muted:#5B6873;--line:#DCE0DC;--accent:#0E5A6A;--pos:#1E7A52;--warn:#9A6410;--neg:#A23A3C;--sans:'IBM Plex Sans',system-ui,sans-serif;--mono:'IBM Plex Mono',ui-monospace,monospace}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:15px;line-height:1.55}
.wrap{max-width:860px;margin:0 auto;padding:40px 22px 80px}
.eyebrow{font-family:var(--mono);font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}
h1{font-size:24px;margin:0 0 4px;letter-spacing:-.01em}
h2{font-size:15px;font-family:var(--mono);text-transform:uppercase;letter-spacing:.06em;margin:32px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}
a{color:var(--accent)}
.card{background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:16px;margin:14px 0}
.kpis{display:flex;gap:24px;flex-wrap:wrap;font-family:var(--mono)}
.kpis .k{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.kpis .v{font-size:20px;font-weight:600}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}
th{font-family:var(--mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);text-align:left;border-bottom:1px solid var(--line);padding:6px 8px}
td{padding:8px;border-bottom:1px solid var(--line);vertical-align:top}
td.num{font-family:var(--mono);text-align:right;white-space:nowrap}
.rng{font-size:10.5px;color:var(--muted)}
tr.grey td{color:var(--muted)}
.src{font-size:11.5px;color:var(--muted);margin-top:3px}
.b{font-family:var(--mono);font-size:9px;letter-spacing:.05em;padding:1px 6px;border-radius:4px;border:1px solid var(--line);white-space:nowrap}
.b-reported{color:var(--pos);background:rgba(30,122,82,.10);border-color:rgba(30,122,82,.3)}
.b-derived{color:var(--accent);background:rgba(14,90,106,.08);border-color:rgba(14,90,106,.3)}
.b-estimated{color:var(--warn);background:rgba(154,100,16,.12);border-color:rgba(154,100,16,.3)}
.lown{font-family:var(--mono);font-size:9px;color:var(--warn)}
ul{margin:6px 0;padding-left:20px}
li{margin:4px 0}
.disclaimer{margin-top:30px;padding:14px 16px;border:1px dashed var(--line);border-radius:10px;font-size:12px;color:var(--muted)}
@media print{body{background:#fff;font-size:11px}.wrap{max-width:none;padding:0}}
</style>
</head>
<body><div class="wrap">
<p class="eyebrow">RU-FX Flow Monitor · дата-нота · методология v${esc(file.methodology_version)} · сгенерировано кодом</p>
<h1>${esc(monthLabelRu(month))} — USD/RUB · CNY/RUB</h1>

<h2>Свод чисел</h2>
<div class="card"><div class="kpis">
<div><div class="k">Вердикт (правило)</div><div class="v">${esc(BIAS_LABEL[v?.bias] ?? '—')}</div></div>
<div><div class="k">net, млрд ₽</div><div class="v">${signed(v?.net_bn, 0)}</div></div>
<div><div class="k">Диапазон USD (q25–q75, n=${esc(v?.n?.usd)})</div><div class="v">${signed(v?.range_pct?.usd?.[0])}…${signed(v?.range_pct?.usd?.[1])}%</div></div>
<div><div class="k">Диапазон CNY (n=${esc(v?.n?.cny)})</div><div class="v">${signed(v?.range_pct?.cny?.[0])}…${signed(v?.range_pct?.cny?.[1])}%</div></div>
<div><div class="k">Покрытие фактами</div><div class="v">${cov}%</div></div>
</div>
<div class="src" style="margin-top:10px">Правило: ${esc(v?.rule)} · выборка диапазона: ${esc(v?.sample)} · покрытие = доля валового потока с basis reported+derived: ФАКТ ${Math.round(cb.reported * 100)}% · РАСЧЁТ ${Math.round(cb.derived * 100)}% · ОЦЕНКА ${Math.round(cb.estimated * 100)}% · <a href="../methodology.html">методология</a></div>
<div class="kpis" style="margin-top:12px">
<div><div class="k">USD/RUB (ЦБ, OTC)</div><div class="v">${fmt(latest?.rates?.usd_rub?.value)}</div></div>
<div><div class="k">CNY/RUB (MOEX)</div><div class="v">${fmt(latest?.rates?.cny_rub_moex?.value, 3)}</div></div>
<div><div class="k">Ключевая ставка</div><div class="v">${fmt(latest?.key_rate?.value)}%</div></div>
<div><div class="k">Brent</div><div class="v">$${fmt(latest?.oil?.brent?.value)}</div></div>
<div><div class="k">Urals-прокси (= Brent − $${fmt(latest?.oil?.urals_proxy?.discount_usd, 0)})</div><div class="v">$${fmt(latest?.oil?.urals_proxy?.value)}</div></div>
</div></div>

<h2>Леджер · млрд ₽-эквивалента</h2>
<div class="card">
<table>
<thead><tr><th>Спрос на валюту</th><th style="text-align:right">base (low–high)</th></tr></thead>
<tbody>${ledgerRows(file.factors, 'demand')}
<tr><td><b>Итог спрос (реальный поток)</b></td><td class="num"><b>${fmt(t?.demand_bn?.base, 0)}</b></td></tr></tbody>
</table>
<table>
<thead><tr><th>Предложение валюты</th><th style="text-align:right">base (low–high)</th></tr></thead>
<tbody>${ledgerRows(file.factors, 'supply')}
<tr><td><b>Итог предложение (реальный поток)</b></td><td class="num"><b>${fmt(t?.supply_bn?.base, 0)}</b></td></tr></tbody>
</table>
<div class="kpis" style="margin-top:12px">
<div><div class="k">net = предложение − спрос</div><div class="v">${signed(t?.net_bn?.base, 0)}</div></div>
<div><div class="k">сценарии net</div><div class="v">${signed(t?.net_bn?.low, 0)} … ${signed(t?.net_bn?.high, 0)}</div></div>
</div>
<div class="src">Факторы с real_flow:false показаны серым и в net не входят. Сортировка: ФАКТ → РАСЧЁТ → ОЦЕНКА, внутри — по base.</div>
</div>

<h2>Календарь фактических дат</h2>
<div class="card"><table>
<thead><tr><th>Дата</th><th>Событие</th><th>Детали / источник</th></tr></thead>
<tbody>
${events
  .map(
    (e: any) => `<tr><td class="num">${esc(e.date)}</td><td>${esc(e.title)}</td>
    <td class="src">${esc(e.sub ?? '')}${e.url ? ` · <a href="${esc(e.url)}">ссылка</a>` : ''}</td></tr>`,
  )
  .join('\n') || '<tr><td colspan="3">календарь месяца пуст</td></tr>'}
</tbody></table></div>

<h2>Историческая база месяца</h2>
${
  hist
    ? `<div class="card">
<table>
<thead><tr><th>Дневные изменения (с 2015)</th><th style="text-align:right">n</th><th style="text-align:right">медиана</th><th style="text-align:right">[q25; q75]</th><th style="text-align:right">доля +</th></tr></thead>
<tbody>
${groupRow('USD · налоговое окно (торги 24–28)', hist.tax_window.usd.window)}
${groupRow('USD · остальные дни', hist.tax_window.usd.rest)}
${groupRow('CNY · налоговое окно (торги 24–28)', hist.tax_window.cny.window)}
${groupRow('CNY · остальные дни', hist.tax_window.cny.rest)}
</tbody></table>
<table>
<thead><tr><th>Месячная доходность USD при условии</th><th style="text-align:right">n</th><th style="text-align:right">медиана</th><th style="text-align:right">[q25; q75]</th><th style="text-align:right">доля +</th></tr></thead>
<tbody>
${groupRow('Минфин: покупки валюты', hist.minfin_ops.usd.buy)}
${groupRow('Минфин: продажи валюты', hist.minfin_ops.usd.sell)}
${groupRow('Минфин: операции приостановлены', hist.minfin_ops.usd.pause)}
${groupRow('Обязательная продажа выручки: действует', hist.fx_sale.usd.active)}
${groupRow('Обязательная продажа выручки: не действует', hist.fx_sale.usd.inactive)}
</tbody></table>
<div class="src">${esc(hist.tax_window.definition)} · ${esc(hist.minfin_ops.definition)} · ${esc(hist.fx_sale.definition)}</div>
</div>`
    : '<div class="card"><div class="src">data/hist_base.json не собран — запусти `npm run history`.</div></div>'
}

<h2>Пробелы данных</h2>
<div class="card"><ul>
${(file.data_gaps ?? []).map((g) => `<li><b>${esc(g.what)}</b> — ${esc(g.why)}</li>`).join('\n') || '<li>не заявлены</li>'}
</ul></div>

<div class="disclaimer">Исследовательский инструмент / decision support. Не является индивидуальной инвестиционной рекомендацией.
Типы данных: ФАКТ — из первоисточника со ссылкой и датой; РАСЧЁТ — по формуле из перечисленных входов; ОЦЕНКА — по описанному методу.
Правила вычислений — <a href="../methodology.html">методология v${esc(file.methodology_version)}</a>. Сгенерировано кодом из data/*.json.</div>
</div></body></html>
`;
  return html;
}

export function writeNote(file: FactorsFile): string {
  const html = generateNote(file);
  const path = notePath(file.month);
  writeText(path, html);
  return path;
}
