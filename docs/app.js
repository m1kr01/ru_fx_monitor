/* RU-FX Flow Monitor — dashboard renderer. Vanilla JS, no build, no deps.
   Data-only mode: every rendered number is reported / derived / estimated / historical;
   the verdict block shows the mechanical rule, not an opinion. */
'use strict';

const $ = (s) => document.querySelector(s);

const RU_MONTHS = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const RU_MON3 = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

const monthLabel = (m) => { if (!m) return '—'; const [y, mo] = m.split('-'); return `${RU_MONTHS[+mo - 1]} ${y}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function n(v, dp = 2) {
  if (v == null || v === '' || isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('ru-RU', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
const signed = (v, dp = 1) => (v == null ? '—' : `${v > 0 ? '+' : ''}${n(v, dp)}`);
function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return esc(iso);
  return d.toLocaleString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtDay(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? esc(String(iso).slice(0, 10)) : d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
}

const BIAS = {
  fx_up: { cls: 'fx_up', label: 'Валюта вверх' },
  rub_up: { cls: 'rub_up', label: 'Рубль вверх' },
  flat: { cls: 'flat', label: 'Flat · внутри мёртвой зоны' },
};
const BASIS_LABEL = { reported: 'ФАКТ', derived: 'РАСЧЁТ', estimated: 'ОЦЕНКА' };
const basisBadge = (b) => `<span class="b b-${esc(b)}">${BASIS_LABEL[b] ?? esc(b)}</span>`;

function signedInterval(bias, range) {
  const [lo, hi] = range || [0, 0];
  if (bias === 'fx_up') return [lo, hi];
  if (bias === 'rub_up') return [-hi, -lo];
  return [-hi, hi];
}
function rangeText(bias, range) {
  const [lo, hi] = range || [0, 0];
  if (bias === 'fx_up') return `+${n(lo, 1)}…+${n(hi, 1)}%`;
  if (bias === 'rub_up') return `−${n(lo, 1)}…−${n(hi, 1)}%`;
  return `±${n(hi, 1)}%`;
}

async function loadJSON(path) {
  try {
    const r = await fetch(path, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch {
    return null;
  }
}

/* ---------- 1. status tiles ---------- */
function tile(k, v, s, tag) {
  return `<div class="tile"><div class="k">${esc(k)}${tag ? ` <span class="tag">${esc(tag)}</span>` : ''}</div><div class="v tnum">${v}</div><div class="s">${s || ''}</div></div>`;
}
function renderStatus(latest) {
  const box = $('#status-tiles');
  if (!latest) { box.innerHTML = '<div class="err">нет data/latest.json — запусти npm run daily</div>'; return; }
  const r = latest.rates || {};
  const o = latest.oil || {};
  const parts = [];
  parts.push(tile('USD / RUB', n(r.usd_rub?.value, 2), r.usd_rub ? `ЦБ · ${r.usd_rub.date || ''}` : 'нет данных', 'OTC'));
  parts.push(tile('CNY / RUB', n(r.cny_rub_moex?.value, 3), 'MOEX · CNYRUB_TOM', 'бирж.'));
  parts.push(tile('CNY / RUB', n(r.cny_rub_cbr?.value, 3), r.cny_rub_cbr ? `ЦБ · ${r.cny_rub_cbr.date || ''}` : 'нет данных', 'ЦБ'));
  parts.push(tile('EUR / RUB', n(r.eur_rub?.value, 2), 'ЦБ', 'OTC'));
  parts.push(tile('Ключевая ставка', latest.key_rate ? n(latest.key_rate.value, 2) + '%' : '—', latest.key_rate ? `ЦБ · ${latest.key_rate.date}` : 'нет данных'));
  parts.push(tile('RUONIA', latest.money_market?.ruonia ? n(latest.money_market.ruonia.value, 2) + '%' : '—', 'overnight ₽'));
  const bt = o.brent;
  const brentSub = !bt || bt.value == null
    ? 'нет данных'
    : bt.stale
      ? `<span style="color:var(--warn)">⚠ данные на ${fmtDay(bt.oil_as_of || bt.date)}</span>`
      : bt.from_cache
        ? `<span style="color:var(--warn)">из кеша · ${fmtDay(bt.oil_as_of || bt.date)}</span>`
        : bt.source || 'BZ=F';
  parts.push(tile('Brent', bt?.value != null ? '$' + n(bt.value, 2) : '—', brentSub, bt?.stale ? 'устар.' : null));
  parts.push(tile('Urals (расчёт)', o.urals_proxy?.value != null ? '$' + n(o.urals_proxy.value, 2) : '—', `= Brent − $${n(o.urals_proxy?.discount_usd, 0)} (дисконт из config)`, '≈'));
  box.innerHTML = parts.join('');
}

/* ---------- 2. mechanical verdict ---------- */
function renderVerdict(factors) {
  const card = $('#verdict-card');
  const v = factors?.verdict;
  const t = factors?.totals;
  if (!v) { card.innerHTML = '<div class="err" style="padding:20px">нет вердикта — запусти npm run build</div>'; return; }
  const b = BIAS[v.bias] || BIAS.flat;
  const cb = v.coverage_breakdown || { reported: 0, derived: 0, estimated: 0 };
  const pct = (x) => Math.round((x ?? 0) * 100);

  const covBar = `<div class="cov-bar" title="ФАКТ ${pct(cb.reported)}% · РАСЧЁТ ${pct(cb.derived)}% · ОЦЕНКА ${pct(cb.estimated)}%">
    <i style="width:${pct(cb.reported)}%;background:var(--pos)"></i>
    <i style="width:${pct(cb.derived)}%;background:var(--accent)"></i>
    <i style="width:${pct(cb.estimated)}%;background:var(--warn)"></i></div>`;

  const top = (v.top_contributors || [])
    .map((c) => `<tr><td>${c.side === 'demand' ? '<span style="color:var(--neg)">↓</span>' : '<span style="color:var(--pos)">↑</span>'} ${esc(c.name)}</td><td class="num">${n(c.base_bn, 0)}</td></tr>`)
    .join('');

  card.innerHTML = `
    <div class="main">
      <span class="chip ${b.cls}">${b.label}</span>
      <div class="range tnum">USD ${rangeText(v.bias, v.range_pct?.usd)} <small>q25–q75 · n=${esc(v.n?.usd)}</small></div>
      <div class="range tnum" style="font-size:22px">CNY ${rangeText(v.bias, v.range_pct?.cny)} <small>n=${esc(v.n?.cny)}</small></div>
      <div class="muted" style="font-size:12px;margin:2px 0 10px">выборка: ${esc(v.sample)}</div>
      <div class="labelrow"><span class="l">net (предложение − спрос)</span><span class="r mono">${signed(v.net_bn, 0)} млрд ₽ · сценарии ${signed(t?.net_bn?.low, 0)}…${signed(t?.net_bn?.high, 0)}</span></div>
      <div class="labelrow"><span class="l">мёртвая зона</span><span class="r mono">±${n(v.dead_zone_bn, 0)} млрд ₽ (5% валового потока)</span></div>
      <div class="labelrow"><span class="l">покрытие фактами (кач-во данных)</span><span class="r mono">${pct(v.fact_coverage)}%</span></div>
      ${covBar}
      <div class="muted mono" style="font-size:10px;margin-top:4px">ФАКТ ${pct(cb.reported)}% · РАСЧЁТ ${pct(cb.derived)}% · ОЦЕНКА ${pct(cb.estimated)}%</div>
      <details>
        <summary>как считается</summary>
        <div class="formula">${esc(v.rule)}</div>
        <div class="formula">bias: net &lt; −0.05·gross → fx_up · |net| &lt; 0.05·gross → flat · net &gt; +0.05·gross → rub_up<br>
диапазон: [q25; q75] доходностей того же календарного месяца (${esc(v.sample)})<br>
покрытие = Σ base(ФАКТ+РАСЧЁТ, real_flow) / Σ base(real_flow)</div>
        <a href="methodology.html#verdict">методология v${esc(v.methodology_version)} →</a>
      </details>
    </div>
    <div class="side">
      <div class="eyebrow" style="margin-bottom:8px">Топ-5 факторов по |вкладу| в net · млрд ₽</div>
      <table class="top-contrib">${top}</table>
      <div class="muted" style="font-size:11px;margin-top:10px">↓ спрос на валюту · ↑ предложение. Полный леджер и происхождение каждого числа — ниже.</div>
    </div>`;
}

/* ---------- 3. ledger with badges + expandable rows ---------- */
let LEDGER_FILE = null;
const BASIS_ORDER = { reported: 0, derived: 1, estimated: 2 };

function factorOriginHTML(f) {
  if (f.basis === 'reported') {
    return `<div class="x-block"><span class="x-k">Источник (ФАКТ)</span>
      <a href="${esc(f.source_url)}" target="_blank" rel="noopener">${esc(f.source_url)}</a> · опубликовано ${esc(f.published_at)}<br>${esc(f.summary)}</div>`;
  }
  if (f.basis === 'derived') {
    const inputs = (f.inputs || [])
      .map((i) => `${esc(i.name)} = <b>${esc(i.value)} ${esc(i.unit)}</b> (<a href="${esc(i.source_url)}" target="_blank" rel="noopener">ист.</a>, ${esc(i.as_of)})`)
      .join('<br>');
    return `<div class="x-block"><span class="x-k">Формула (РАСЧЁТ)</span>${esc(f.formula)}</div>
      <div class="x-block"><span class="x-k">Входы</span>${inputs}</div>`;
  }
  return `<div class="x-block"><span class="x-k">Метод (ОЦЕНКА)</span>${esc(f.method)}</div>`;
}

function expandHTML(f) {
  const a = f.amount_rub_bn;
  const nominal = !f.fx_relevance?.real_flow
    ? `<div class="x-block"><span class="x-k">Почему не в net</span>${esc(f.fx_relevance.note)}</div>`
    : '';
  return `<div class="x-block"><span class="x-k">Механика</span>${esc(f.mechanics)}</div>
    ${factorOriginHTML(f)}
    <div class="x-block"><span class="x-k">Разброс</span>low ${n(a.low, 0)} · base ${n(a.base, 1)} · high ${n(a.high, 0)} млрд ₽${f.basis === 'estimated' ? ' (расширен по методу)' : ''}</div>
    ${nominal}
    <a href="methodology.html#cat-${esc(f.category)}">¶ методология категории</a>`;
}

function factorRow(f, maxBase, idx) {
  const grey = !f.fx_relevance?.real_flow;
  const w = maxBase > 0 ? Math.max(2, Math.round((f.amount_rub_bn.base / maxBase) * 100)) : 0;
  const nominalFlag = grey ? ' <span class="flag nominal">номинально</span>' : '';
  return `<tr class="f-row ${grey ? 'greyed' : ''}" data-x="x-${idx}">
    <td><div class="f-name"><span class="nm">${basisBadge(f.basis)} ${esc(f.name)}${nominalFlag}</span>
      <span class="meta">${esc(f.id)} · ${esc(f.timing)}</span>
      <div class="bar" style="width:${w}%"></div></div></td>
    <td class="f-amt"><span class="base">${n(f.amount_rub_bn.base, 1)}</span><br><span class="rng">${n(f.amount_rub_bn.low, 0)}–${n(f.amount_rub_bn.high, 0)}</span></td>
  </tr>
  <tr class="f-expand" id="x-${idx}" hidden><td colspan="2">${expandHTML(f)}</td></tr>`;
}

function ledgerCol(side, factors, totals, maxBase, startIdx) {
  const list = factors
    .filter((f) => f.side === side)
    .sort((a, b) => BASIS_ORDER[a.basis] - BASIS_ORDER[b.basis] || b.amount_rub_bn.base - a.amount_rub_bn.base);
  const isDemand = side === 'demand';
  const eff = isDemand ? totals?.demand_bn : totals?.supply_bn;
  const nom = isDemand ? totals?.demand_nominal_bn : totals?.supply_nominal_bn;
  let idx = startIdx;
  const rows = list.map((f) => factorRow(f, maxBase, idx++)).join('') || '<tr><td class="muted" colspan="2">нет факторов</td></tr>';
  return {
    html: `<div class="ledger-col ${side}">
    <h3>${isDemand ? '↓ Спрос на валюту' : '↑ Предложение валюты'}</h3>
    <table class="flows"><thead><tr><th>Фактор (клик — происхождение числа)</th><th style="text-align:right">млрд ₽</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="ledger-total"><span>Итог (реальный поток)</span><span class="v">${n(eff?.base, 0)}</span></div>
    ${nom && Math.round(nom.base) !== Math.round(eff?.base ?? 0) ? `<div class="labelrow" style="border:none;padding-top:2px"><span class="l">вкл. номинальные</span><span class="r mono muted">${n(nom.base, 0)} млрд ₽</span></div>` : ''}
  </div>`,
    nextIdx: idx,
  };
}

function renderLedger(factors) {
  const grid = $('#ledger-grid');
  const banner = $('#net-banner');
  const covBox = $('#coverage-summary');
  if (!factors?.factors?.length) { grid.innerHTML = '<div class="err">нет факторов — запусти /monthly</div>'; banner.innerHTML = ''; return; }
  LEDGER_FILE = factors;
  const maxBase = Math.max(...factors.factors.map((f) => f.amount_rub_bn.base), 1);
  const t = factors.totals || {};
  const d = ledgerCol('demand', factors.factors, t, maxBase, 0);
  const s = ledgerCol('supply', factors.factors, t, maxBase, d.nextIdx);
  grid.innerHTML = d.html + s.html;

  grid.addEventListener('click', (e) => {
    const row = e.target.closest('tr.f-row');
    if (!row || e.target.closest('a')) return;
    const x = document.getElementById(row.dataset.x);
    if (x) x.hidden = !x.hidden;
  });

  const cb = factors.verdict?.coverage_breakdown || { reported: 0, derived: 0, estimated: 0 };
  const pct = (x) => Math.round((x ?? 0) * 100);
  covBox.innerHTML = `<div class="cov-summary">
    <span>net = <b>${signed(t.net_bn?.base, 0)} млрд ₽</b></span>
    <span style="color:var(--pos)">ФАКТ ${pct(cb.reported)}%</span>
    <span style="color:var(--accent)">РАСЧЁТ ${pct(cb.derived)}%</span>
    <span style="color:var(--warn)">ОЦЕНКА ${pct(cb.estimated)}%</span>
    <span class="muted">доли валового потока (real_flow)</span>
  </div>`;

  const net = t.net_bn?.base ?? 0;
  const dz = factors.verdict?.dead_zone_bn ?? 0;
  const cls = net > dz ? 'pos' : net < -dz ? 'neg' : 'flat';
  const dir = net < -dz ? 'спрос > предложение' : net > dz ? 'предложение > спрос' : 'внутри мёртвой зоны';
  banner.innerHTML = `<div class="net-banner ${cls}">
    <span>NET-поток · ${esc(dir)}</span>
    <span class="big tnum">${signed(net, 0)} млрд ₽</span>
    <span class="mono" style="font-size:12px">сценарии: ${signed(t.net_bn?.low, 0)} … ${signed(t.net_bn?.high, 0)} · мёртвая зона ±${n(dz, 0)}</span>
  </div>`;
}

/* ---------- 4. calendar ---------- */
const KIND_LABEL = { redemption: 'погашение', tax: 'налоги', cbr: 'ЦБ', minfin: 'Минфин', opec: 'ОПЕК+', other: 'событие' };
function renderCalendar(cal) {
  const box = $('#timeline');
  const events = (cal?.events || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!events.length) { box.innerHTML = '<div class="muted">календарь пуст — заполни data/calendar.json (/monthly, /weekly)</div>'; return; }
  box.innerHTML = events.map((e) => {
    const d = new Date(e.date);
    const day = isNaN(d) ? '' : String(d.getUTCDate()).padStart(2, '0');
    const mon = isNaN(d) ? '' : RU_MON3[d.getUTCMonth()];
    const url = e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.amount || 'ссылка')}</a>` : esc(e.amount || '');
    return `<div class="tl-item">
      <div class="tl-date"><span class="d2 tnum">${day}</span>${mon}</div>
      <div class="tl-body"><div class="t"><span class="kind ${esc(e.kind || 'other')}">${KIND_LABEL[e.kind] || 'событие'}</span>${esc(e.title)}</div>
        <div class="sub">${esc(e.sub || '')}${e.sub && url ? ' · ' : ''}${url}</div></div>
    </div>`;
  }).join('');
}

/* ---------- 5. seasonality heatmap (green = FX up, red = RUB up) ---------- */
let SEASO = null;
let SEASO_CUR = 'usd';
let SEASO_MONTH_IDX = new Date().getUTCMonth();
function heatColor(v) {
  if (v == null) return { bg: 'transparent', fg: 'var(--muted)' };
  const mag = Math.min(Math.abs(v) / 8, 1);
  const a = 0.12 + mag * 0.73;
  const bg = v > 0 ? `rgba(30,122,82,${a.toFixed(2)})` : `rgba(162,58,60,${a.toFixed(2)})`;
  return { bg, fg: mag > 0.62 ? '#fff' : 'var(--ink)' };
}
function seasoCaption(m) {
  const cap = $('#seaso-caption');
  if (!cap) return;
  const idx = SEASO_MONTH_IDX;
  const years = m.years.filter((y) => m.returns[String(y)]?.[idx] != null);
  const vals = years.map((y) => m.returns[String(y)][idx]);
  if (!vals.length) { cap.innerHTML = ''; cap.className = 'seaso-caption'; return; }
  const up = vals.filter((v) => v > 0).length;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const reds = years.filter((y) => m.returns[String(y)][idx] < 0);
  const mon = RU_MONTHS[idx];
  const Mon = mon.charAt(0).toUpperCase() + mon.slice(1);
  const dir = avg > 0 ? 'курс вверх' : 'курс вниз';
  const redTxt = reds.length ? ` Годы со знаком минус: ${reds.join(', ')}.` : ' Лет со знаком минус нет.';
  cap.className = 'seaso-caption ' + (avg > 0 ? 'pos' : 'neg');
  cap.innerHTML = `<b>${Mon}</b> · ${SEASO_CUR.toUpperCase()}/RUB: ${dir} в <b>${up} из ${vals.length}</b> лет (${years[0]}–${years[years.length - 1]}), средн. <b>${signed(avg, 1)}%</b>.${redTxt} Close-to-close по истории ЦБ (historical).`;
}
function renderSeasonality() {
  const box = $('#heatmap');
  const m = SEASO?.[SEASO_CUR];
  if (!m?.years?.length) { box.innerHTML = '<div class="muted">нет data/seasonality.json — запусти npm run seasonality</div>'; const cap = $('#seaso-caption'); if (cap) cap.innerHTML = ''; return; }
  let h = '<table><thead><tr><th></th>' + RU_MON3.map((x) => `<th>${x}</th>`).join('') + '</tr></thead><tbody>';
  for (const y of m.years) {
    const row = m.returns[String(y)] || [];
    h += `<tr><td class="yr">${y}</td>` + row.map((v) => {
      const c = heatColor(v);
      return `<td class="cell"><span style="background:${c.bg};color:${c.fg}">${v == null ? '' : n(v, 1)}</span></td>`;
    }).join('') + '</tr>';
  }
  h += `<tr class="summary"><td class="yr">сред.</td>` + m.avg_by_month.map((v) => {
    if (v == null) return '<td class="cell"></td>';
    const up = v > 0;
    return `<td class="cell"><span class="arrow ${up ? 'up' : 'down'}" title="${n(v, 1)}%">${up ? '▲' : '▼'}${n(Math.abs(v), 1)}</span></td>`;
  }).join('') + '</tr>';
  h += `<tr><td class="yr">% лет↑</td>` + m.pos_share_by_month.map((v) =>
    `<td class="cell"><span class="muted">${v == null ? '' : Math.round(v * 100)}</span></td>`).join('') + '</tr>';
  h += '</tbody></table>';
  box.innerHTML = h;
  seasoCaption(m);
}

/* ---------- 6. historical base ---------- */
let HIST = null;
let HIST_CUR = 'usd';
function histRow(label, g, unit = '%') {
  if (!g || g.n === 0) {
    return `<tr><td>${esc(label)}</td><td class="num">0</td><td class="num" colspan="3">нет наблюдений</td></tr>`;
  }
  return `<tr><td>${esc(label)}${g.low_n ? ' <span class="lown">мало данных (n&lt;8)</span>' : ''}</td>
    <td class="num">${g.n}</td>
    <td class="num">${signed(g.median_pct, 2)}${unit}</td>
    <td class="num">[${signed(g.q25_pct, 2)}; ${signed(g.q75_pct, 2)}]</td>
    <td class="num">${g.pos_share == null ? '—' : Math.round(g.pos_share * 100) + '%'}</td></tr>`;
}
function renderHistBase() {
  const box = $('#histbase-card');
  if (!HIST) { box.innerHTML = '<div class="muted">нет data/hist_base.json — запусти npm run history</div>'; return; }
  const cur = HIST_CUR;
  const tw = HIST.tax_window[cur];
  const mo = HIST.minfin_ops[cur];
  const fs = HIST.fx_sale[cur];
  const sm = HIST.small_moves[cur];
  const head = `<thead><tr><th>условие</th><th>n</th><th>медиана</th><th>[q25; q75]</th><th>доля +</th></tr></thead>`;
  box.innerHTML = `
    <div class="hist-h">Дневные изменения курса · с 2015 · ${cur.toUpperCase()}</div>
    <table class="hist-table">${head}<tbody>
      ${histRow('налоговое окно (торги 24–28, ЕНП 28-го)', tw.window)}
      ${histRow('остальные дни месяца', tw.rest)}
    </tbody></table>
    <div class="hist-h">Месячная доходность при операциях Минфина (бюджетное правило) · ${cur.toUpperCase()}</div>
    <table class="hist-table">${head}<tbody>
      ${histRow('покупки валюты/золота', mo.buy)}
      ${histRow('продажи валюты/золота', mo.sell)}
      ${histRow('операции приостановлены', mo.pause)}
    </tbody></table>
    <div class="hist-h">Месячная доходность и указ об обязательной продаже выручки · ${cur.toUpperCase()}</div>
    <table class="hist-table">${head}<tbody>
      ${histRow('указ действует', fs.active)}
      ${histRow('указ не действует', fs.inactive)}
    </tbody></table>
    <div class="muted" style="font-size:11.5px">Справка (мёртвая зона): месяцев с |Δ| &lt; 1% — ${Math.round((sm?.share_lt_1pct ?? 0) * 100)}%, с |Δ| &lt; 2% — ${Math.round((sm?.share_lt_2pct ?? 0) * 100)}% (n=${sm?.n}). Датасет Минфина: ${HIST.minfin_ops.dataset_months} мес. Определения — <a href="methodology.html#histbase">методология</a>.</div>`;
}

/* ---------- 7. track record ---------- */
let TRACK = null;
let TRACK_NOTES = [];
let TRACK_CUR = 'usd';

function entryForCurrency(e, cur) {
  const range = cur === 'cny' ? (e.forecast_range_pct_cny ?? e.forecast_range_pct) : e.forecast_range_pct;
  const actual = cur === 'cny' ? e.actual_pct_cny : e.actual_pct_usd;
  return { range, actual };
}
function dirOk(bias, actual) {
  if (actual == null) return null;
  if (bias === 'flat') return Math.abs(actual) < 1;
  return bias === 'fx_up' ? actual > 0 : actual < 0;
}
function entryStatus(e, cur) {
  const { range, actual } = entryForCurrency(e, cur);
  if (actual == null) return { code: 'open' };
  const [lo, hi] = signedInterval(e.bias, range);
  if (actual >= lo && actual <= hi) return { code: 'in', color: 'var(--pos)', mark: '✓' };
  if (dirOk(e.bias, actual)) return { code: 'dir', color: 'var(--warn)', mark: '≈' };
  return { code: 'miss', color: 'var(--neg)', mark: '✗' };
}
function trackChart(e, cur, D) {
  const w = 100, h = 22, midY = 11;
  const { range, actual } = entryForCurrency(e, cur);
  const x = (p) => ((Math.max(-D, Math.min(D, p)) + D) / (2 * D)) * w;
  const [lo, hi] = signedInterval(e.bias, range);
  const zeroX = x(0);
  const bar = `<rect x="${x(lo).toFixed(1)}" y="6" width="${Math.max(1, x(hi) - x(lo)).toFixed(1)}" height="10" rx="2" fill="var(--line)" fill-opacity="0.6" stroke="var(--muted)" stroke-opacity="0.4"/>`;
  const zero = `<line x1="${zeroX}" y1="1" x2="${zeroX}" y2="21" stroke="var(--line)" stroke-width="1"/>`;
  let dot = '';
  if (actual != null) {
    const st = entryStatus(e, cur);
    dot = `<circle cx="${x(actual).toFixed(1)}" cy="${midY}" r="3.5" fill="${st.color}"/>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" width="100%" height="${h}">${zero}${bar}${dot}</svg>`;
}
function renderTrack() {
  const head = $('#track-head');
  const list = $('#track-list');
  const smallnBox = $('#track-smalln');
  const rows = (TRACK || []).slice().sort((a, b) => String(b.month).localeCompare(String(a.month)));
  if (!rows.length) { list.innerHTML = '<div class="muted">трек-рекорд пуст — закрывай месяцы через /close-month</div>'; head.innerHTML = ''; return; }

  const cur = TRACK_CUR;
  const closed = rows.filter((e) => entryForCurrency(e, cur).actual != null);
  const inRange = closed.filter((e) => entryStatus(e, cur).code === 'in').length;
  const dirRight = closed.filter((e) => { const s = entryStatus(e, cur).code; return s === 'in' || s === 'dir'; }).length;
  const errs = closed.map((e) => {
    const { range, actual } = entryForCurrency(e, cur);
    const [lo, hi] = signedInterval(e.bias, range);
    return actual >= lo && actual <= hi ? 0 : Math.min(Math.abs(actual - lo), Math.abs(actual - hi));
  });
  const meanErr = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null;

  head.innerHTML = `
    <div class="track-big"><div class="v tnum">${dirRight} из ${closed.length}</div><div class="k">направление верно</div></div>
    <div class="track-big"><div class="v tnum">${inRange} из ${closed.length}</div><div class="k">факт в диапазоне</div></div>
    <div class="track-big"><div class="v tnum">${meanErr == null ? '—' : n(meanErr, 1)}</div><div class="k">средняя ошибка, п.п.</div></div>`;

  smallnBox.innerHTML = closed.length < 6 ? `<div class="smalln">выборка мала (n=${closed.length}) — статистика не устойчива</div>` : '';

  const D = Math.max(6, ...rows.flatMap((e) => {
    const { range, actual } = entryForCurrency(e, cur);
    const [lo, hi] = signedInterval(e.bias, range);
    return [Math.abs(lo), Math.abs(hi), Math.abs(actual || 0)];
  }));

  list.innerHTML = rows.map((e) => {
    const { range, actual } = entryForCurrency(e, cur);
    const st = entryStatus(e, cur);
    const v0 = (e.methodology_version ?? 0) === 0 ? ' <span class="tag-v0">v0</span>' : '';
    const cap = actual == null
      ? `<span class="muted">прогноз ${rangeText(e.bias, range)} · открыт</span>`
      : `прогноз ${rangeText(e.bias, range)}, факт <span class="st-${st.code === 'in' ? 'ok' : st.code === 'dir' ? 'dir' : 'miss'}">${signed(actual, 1)}% ${st.mark}</span>`;
    const noteLink = TRACK_NOTES.includes(e.month) ? `<a href="notes/${e.month}.html" target="_blank" rel="noopener">нота</a>` : '<span class="muted">—</span>';
    return `<div class="track-row">
      <span class="m">${monthLabel(e.month)}${v0}</span>
      <div class="track-chart" title="${esc(e.revision_notes || '')}">${trackChart(e, cur, D)}</div>
      <span class="cap">${cap}</span>
      <span class="note-a">${noteLink}</span>
    </div>`;
  }).join('');
}

/* ---------- 8. notes ---------- */
function renderNotes(index) {
  const box = $('#notes-list');
  const notes = (index?.notes || []).slice().sort().reverse();
  if (!notes.length) { box.innerHTML = '<div class="muted">нот пока нет — они появятся после /monthly</div>'; return; }
  box.innerHTML = notes.map((m) => `<a class="note-link" href="notes/${m}.html" target="_blank" rel="noopener">Дата-нота <span class="mono">${m}</span> · ${monthLabel(m)}</a>`).join('');
}

/* ---------- header / footer ---------- */
function renderHeader(index, latest, factors) {
  $('#month-pill').textContent = monthLabel(index?.current_month);
  const parts = [];
  if (latest?.generated_at) parts.push(`данные ${fmtDateTime(latest.generated_at)}`);
  if (latest?.meta?.errors?.length) parts.push(`<span class="err">источников с ошибкой: ${latest.meta.errors.length}</span>`);
  $('#updated-line').innerHTML = parts.join('<br>') || '—';
  $('#verdict-title').textContent = `Вердикт · ${monthLabel(index?.current_month)} · правило v${factors?.methodology_version ?? '1'}`;
  const mv = $('#mv');
  if (mv && factors?.methodology_version) mv.textContent = factors.methodology_version;
}
function renderFooter(index, summary, config) {
  $('#gen-line').textContent = `свод ${fmtDateTime(summary?.generated_at || index?.generated_at)}`;
  const repo = $('#repo-link');
  if (repo && config?.repo_url) repo.href = config.repo_url;
}

/* ---------- boot ---------- */
(async function main() {
  const index = (await loadJSON('data/index.json')) || {};
  const month = index.current_month;
  if (month) SEASO_MONTH_IDX = parseInt(month.split('-')[1], 10) - 1;
  const [latest, summary, factors, calendar, seasonality, track, hist, config] = await Promise.all([
    loadJSON('data/latest.json'),
    loadJSON('data/summary.json'),
    month ? loadJSON(`data/factors/${month}.json`) : Promise.resolve(null),
    loadJSON('data/calendar.json'),
    loadJSON('data/seasonality.json'),
    loadJSON('data/track_record.json'),
    loadJSON('data/hist_base.json'),
    loadJSON('data/config.json'),
  ]);

  renderHeader(index, latest, factors);
  renderStatus(latest);
  renderVerdict(factors);
  renderLedger(factors);
  renderCalendar(calendar);
  SEASO = seasonality;
  renderSeasonality();
  HIST = hist;
  renderHistBase();
  TRACK = track;
  TRACK_NOTES = index?.notes || [];
  renderTrack();
  renderNotes(index);
  renderFooter(index, summary, config);

  $('#seaso-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    SEASO_CUR = btn.dataset.cur;
    document.querySelectorAll('#seaso-toggle button').forEach((b) => b.classList.toggle('active', b === btn));
    renderSeasonality();
  });
  $('#hist-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    HIST_CUR = btn.dataset.cur;
    document.querySelectorAll('#hist-toggle button').forEach((b) => b.classList.toggle('active', b === btn));
    renderHistBase();
  });
  $('#track-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    TRACK_CUR = btn.dataset.cur;
    document.querySelectorAll('#track-toggle button').forEach((b) => b.classList.toggle('active', b === btn));
    renderTrack();
  });
})();
