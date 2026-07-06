/* RU-FX Flow Monitor — dashboard renderer. Vanilla JS, no build, no deps. */
'use strict';

const $ = (s) => document.querySelector(s);
const el = (t, cls, html) => {
  const n = document.createElement(t);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

const RU_MONTHS = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const RU_MON3 = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];

const monthLabel = (m) => { if (!m) return '—'; const [y, mo] = m.split('-'); return `${RU_MONTHS[+mo - 1]} ${y}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function n(v, dp = 2) {
  if (v == null || v === '' || isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('ru-RU', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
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
  fx_up: { cls: 'fx_up', label: 'Валюта вверх · рубль слабее' },
  rub_up: { cls: 'rub_up', label: 'Рубль укрепляется' },
  flat: { cls: 'flat', label: 'Боковик' },
};
function signedInterval(bias, range) {
  const [lo, hi] = range || [0, 0];
  if (bias === 'fx_up') return [lo, hi];
  if (bias === 'rub_up') return [-hi, -lo];
  return [-hi, hi];
}
function rangeText(bias, range) {
  const [lo, hi] = range || [0, 0];
  if (bias === 'fx_up') return `+${n(lo, 0)}…+${n(hi, 0)}%`;
  if (bias === 'rub_up') return `−${n(lo, 0)}…−${n(hi, 0)}%`;
  return `±${n(hi, 0)}%`;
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
  parts.push(tile('Ключевая ставка', latest.key_rate ? n(latest.key_rate.value, 2) + '%' : '—', latest.key_rate ? 'ЦБ РФ' : 'нет данных'));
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
  parts.push(tile('Urals (прокси)', o.urals_proxy?.value != null ? '$' + n(o.urals_proxy.value, 2) : '—', `Brent − $${n(o.urals_proxy?.discount_usd, 0)} · оценка`, '≈'));
  box.innerHTML = parts.join('');
}

/* ---------- 2. verdict ---------- */
function renderVerdict(factors, summary) {
  const card = $('#verdict-card');
  const v = factors?.verdict || summary?.verdict;
  const totals = factors?.totals || summary?.totals;
  const model = factors?.model || summary?.model;
  if (!v) { card.innerHTML = '<div class="err" style="padding:20px">нет вердикта — запусти /monthly и npm run build</div>'; return; }
  const b = BIAS[v.bias] || BIAS.flat;
  const conf = Math.round((v.confidence ?? 0) * 100);

  const byCur = v.by_currency
    ? `<div class="labelrow"><span class="l">По валютам</span><span class="r mono">USD ${rangeText(v.by_currency.usd?.bias || v.bias, v.by_currency.usd?.range_pct || v.range_pct)} · CNY ${rangeText(v.by_currency.cny?.bias || v.bias, v.by_currency.cny?.range_pct || v.range_pct)}</span></div>`
    : '';

  const net = totals?.net_bn?.base;
  const netTxt = net != null ? `${net > 0 ? '+' : ''}${n(net, 0)} млрд ₽` : '—';
  const modelRow = model
    ? `<div class="labelrow"><span class="l">Механический байес по net</span><span class="r mono">${(BIAS[model.suggested_bias] || {}).label || model.suggested_bias}${model.agrees_with_verdict ? ' ✓' : ' ⚠ расходится'}</span></div>`
    : '';

  card.innerHTML = `
    <div class="main">
      <span class="chip ${b.cls}">${b.label}</span>
      <div class="range tnum">${rangeText(v.bias, v.range_pct)}</div>
      <div class="muted" style="font-size:12px;margin-bottom:10px">прогнозный диапазон движения курса за месяц</div>
      <div class="labelrow"><span class="l">Уверенность</span><span class="r mono">${conf}%</span></div>
      <div class="meter"><i style="width:${conf}%"></i></div>
      <div class="labelrow"><span class="l">Внутримесячный паттерн</span><span class="r">${esc(v.intramonth || '—')}</span></div>
      ${byCur}
      <div class="labelrow"><span class="l">Нетто-поток (supply − demand)</span><span class="r mono">${netTxt}</span></div>
      ${modelRow}
    </div>
    <div class="side">
      <div class="thesis"><b>Тезис</b>${esc(v.thesis || '—')}</div>
      <div class="thesis"><b>Анти-тезис</b>${esc(v.antithesis || '—')}</div>
      <div class="thesis"><b>Что изменит мнение</b></div>
      <ul class="switches">${(v.switches || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li class="muted">—</li>'}</ul>
    </div>`;
}

/* ---------- 3. ledger ---------- */
function factorRow(f, maxBase) {
  const grey = !f.fx_relevance?.real_flow || !f.verified;
  const w = maxBase > 0 ? Math.max(2, Math.round((f.amount_rub_bn.base / maxBase) * 100)) : 0;
  const flags = [];
  if (!f.fx_relevance?.real_flow) flags.push('<span class="flag nominal">номинально</span>');
  if (!f.verified) flags.push('<span class="flag warn">⚠ не верифиц.</span>');
  const src = (f.sources || []).find((s) => s.url);
  const meta = [f.id, f.timing, src ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">источник</a>` : '']
    .filter(Boolean).join(' · ');
  return `<tr class="${grey ? 'greyed' : ''}">
    <td><div class="f-name"><span class="nm">${esc(f.name)} ${flags.join(' ')}</span>
      <span class="meta">${meta}${f.fx_relevance?.note ? ' · ' + esc(f.fx_relevance.note) : ''}</span>
      <div class="bar" style="width:${w}%"></div></div></td>
    <td class="f-amt"><span class="base">${n(f.amount_rub_bn.base, 1)}</span><br><span class="rng">${n(f.amount_rub_bn.low, 0)}–${n(f.amount_rub_bn.high, 0)}</span></td>
  </tr>`;
}
function ledgerCol(side, factors, totals, maxBase) {
  const list = factors.filter((f) => f.side === side).sort((a, b) => b.amount_rub_bn.base - a.amount_rub_bn.base);
  const isDemand = side === 'demand';
  const eff = isDemand ? totals?.demand_bn : totals?.supply_bn;
  const nom = isDemand ? totals?.demand_nominal_bn : totals?.supply_nominal_bn;
  const rows = list.map((f) => factorRow(f, maxBase)).join('') || '<tr><td class="muted" colspan="2">нет факторов</td></tr>';
  return `<div class="ledger-col ${side}">
    <h3>${isDemand ? '↓ Спрос на валюту' : '↑ Предложение валюты'}</h3>
    <table class="flows"><thead><tr><th>Фактор</th><th style="text-align:right">млрд ₽</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="ledger-total"><span>Итог (реальный поток)</span><span class="v">${n(eff?.base, 0)}</span></div>
    ${nom && Math.round(nom.base) !== Math.round(eff?.base ?? 0) ? `<div class="labelrow" style="border:none;padding-top:2px"><span class="l">вкл. номинальные</span><span class="r mono muted">${n(nom.base, 0)} млрд ₽</span></div>` : ''}
  </div>`;
}
function renderLedger(factors) {
  const grid = $('#ledger-grid');
  const banner = $('#net-banner');
  if (!factors?.factors?.length) { grid.innerHTML = '<div class="err">нет факторов — запусти /monthly</div>'; banner.innerHTML = ''; return; }
  const maxBase = Math.max(...factors.factors.map((f) => f.amount_rub_bn.base), 1);
  const t = factors.totals || {};
  grid.innerHTML = ledgerCol('demand', factors.factors, t, maxBase) + ledgerCol('supply', factors.factors, t, maxBase);
  const net = t.net_bn?.base ?? 0;
  const cls = net > 3 ? 'pos' : net < -3 ? 'neg' : 'flat';
  const dir = net < 0 ? 'перевес спроса → давление на рубль вниз' : net > 0 ? 'перевес предложения → поддержка рубля' : 'баланс';
  banner.innerHTML = `<div class="net-banner ${cls}">
    <span>NET-поток · ${esc(dir)}</span>
    <span class="big tnum">${net > 0 ? '+' : ''}${n(net, 0)} млрд ₽</span>
    <span class="mono" style="font-size:12px">сценарии: ${n(t.net_bn?.low, 0)} … ${n(t.net_bn?.high, 0)}</span>
  </div>`;
}

/* ---------- 4. calendar ---------- */
const KIND_LABEL = { redemption: 'погашение', tax: 'налоги', cbr: 'ЦБ', minfin: 'Минфин', opec: 'ОПЕК+', other: 'событие' };
function renderCalendar(cal, month) {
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

/* ---------- 5. seasonality heatmap ---------- */
let SEASO = null;
let SEASO_CUR = 'usd';
let SEASO_MONTH_IDX = new Date().getUTCMonth();
function heatColor(v) {
  if (v == null) return { bg: 'transparent', fg: 'var(--muted)' };
  const mag = Math.min(Math.abs(v) / 8, 1);
  const a = 0.12 + mag * 0.73;
  const bg = v > 0 ? `rgba(162,58,60,${a.toFixed(2)})` : `rgba(30,122,82,${a.toFixed(2)})`;
  return { bg, fg: mag > 0.62 ? '#fff' : 'var(--ink)' };
}
// Live caption derived from the matrix — the worded seasonality claim can never
// drift from the data because it is computed from it on every render.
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
  const dir = avg > 0 ? 'рост валюты (ослабление рубля)' : 'укрепление рубля';
  const redTxt = reds.length ? ` Красные годы: ${reds.join(', ')}.` : ' Красных лет не было.';
  cap.className = 'seaso-caption ' + (avg > 0 ? 'neg' : 'pos');
  cap.innerHTML = `<b>${Mon}</b> · ${SEASO_CUR.toUpperCase()}/RUB: ${dir} в <b>${up} из ${vals.length}</b> лет (${years[0]}–${years[years.length - 1]}), средн. <b>${avg > 0 ? '+' : ''}${n(avg, 1)}%</b>.${redTxt} Close-to-close по истории ЦБ.`;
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
  // summary: avg arrow, pos share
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

/* ---------- 6. track record ---------- */
function trackChart(entry, D) {
  const w = 100, h = 22, midY = 11;
  const x = (p) => ((Math.max(-D, Math.min(D, p)) + D) / (2 * D)) * w;
  const [lo, hi] = signedInterval(entry.bias, entry.forecast_range_pct);
  const zeroX = x(0);
  const bar = `<rect x="${x(lo).toFixed(1)}" y="6" width="${Math.max(1, x(hi) - x(lo)).toFixed(1)}" height="10" rx="2" fill="var(--accent-bg)" stroke="var(--accent)" stroke-opacity="0.5"/>`;
  const zero = `<line x1="${zeroX}" y1="1" x2="${zeroX}" y2="21" stroke="var(--line)" stroke-width="1"/>`;
  let dot = '';
  if (entry.actual_pct_usd != null) {
    const ax = x(entry.actual_pct_usd);
    const col = entry.hit ? 'var(--pos)' : 'var(--neg)';
    dot = `<circle cx="${ax.toFixed(1)}" cy="${midY}" r="3.5" fill="${col}"/>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" width="100%" height="${h}">${zero}${bar}${dot}</svg>`;
}
function renderTrack(track, summary) {
  const head = $('#track-head');
  const list = $('#track-list');
  const st = summary?.track_stats || {};
  head.innerHTML = [
    tile('Hit-rate', st.hit_rate != null ? Math.round(st.hit_rate * 100) + '%' : '—', 'факт в диапазоне'),
    tile('Средн. ошибка', st.mean_abs_error_pp != null ? n(st.mean_abs_error_pp, 1) + ' пп' : '—', 'по закрытым мес.'),
    tile('Угадан знак', st.bias_hit_rate != null ? Math.round(st.bias_hit_rate * 100) + '%' : '—', 'направление'),
    tile('Закрыто мес.', st.n_closed ?? 0, 'в трек-рекорде'),
  ].join('');

  const rows = (track || []).slice().sort((a, b) => String(b.month).localeCompare(String(a.month)));
  if (!rows.length) { list.innerHTML = '<div class="muted">трек-рекорд пуст — закрывай месяцы через /close-month</div>'; return; }
  const D = Math.max(6, ...rows.flatMap((e) => [
    Math.abs(signedInterval(e.bias, e.forecast_range_pct)[0]),
    Math.abs(signedInterval(e.bias, e.forecast_range_pct)[1]),
    Math.abs(e.actual_pct_usd || 0),
  ]));
  list.innerHTML = rows.map((e) => {
    const badge = e.hit == null
      ? '<span class="hit-badge pending">открыт</span>'
      : `<span class="hit-badge ${e.hit ? 'y' : 'n'}">${e.hit ? '✓ hit' : '✗ miss'}${e.actual_pct_usd != null ? '<br>' + (e.actual_pct_usd > 0 ? '+' : '') + n(e.actual_pct_usd, 1) + '%' : ''}</span>`;
    return `<div class="track-row">
      <span class="m">${monthLabel(e.month)}</span>
      <div class="track-chart" title="${esc(e.revision_notes || '')}">${trackChart(e, D)}</div>
      ${badge}
    </div>`;
  }).join('');
}

/* ---------- 7. notes ---------- */
function renderNotes(index) {
  const box = $('#notes-list');
  const notes = (index?.notes || []).slice().sort().reverse();
  if (!notes.length) { box.innerHTML = '<div class="muted">нот пока нет — они появятся после /monthly</div>'; return; }
  box.innerHTML = notes.map((m) => `<a class="note-link" href="notes/${m}.html" target="_blank" rel="noopener">Нота <span class="mono">${m}</span> · ${monthLabel(m)}</a>`).join('');
}

/* ---------- header / footer ---------- */
function renderHeader(index, latest, summary) {
  $('#month-pill').textContent = monthLabel(index?.current_month);
  const parts = [];
  if (latest?.generated_at) parts.push(`данные ${fmtDateTime(latest.generated_at)}`);
  if (latest?.meta?.errors?.length) parts.push(`<span class="err">источников с ошибкой: ${latest.meta.errors.length}</span>`);
  $('#updated-line').innerHTML = parts.join('<br>') || '—';
  $('#verdict-title').textContent = `Вердикт · ${monthLabel(index?.current_month)}`;
}
function renderFooter(index, summary) {
  $('#gen-line').textContent = `свод ${fmtDateTime(summary?.generated_at || index?.generated_at)}`;
}

/* ---------- boot ---------- */
(async function main() {
  const index = (await loadJSON('data/index.json')) || {};
  const month = index.current_month;
  if (month) SEASO_MONTH_IDX = parseInt(month.split('-')[1], 10) - 1;
  const [latest, summary, factors, calendar, seasonality, track] = await Promise.all([
    loadJSON('data/latest.json'),
    loadJSON('data/summary.json'),
    month ? loadJSON(`data/factors/${month}.json`) : Promise.resolve(null),
    loadJSON('data/calendar.json'),
    loadJSON('data/seasonality.json'),
    loadJSON('data/track_record.json'),
  ]);

  renderHeader(index, latest, summary);
  renderStatus(latest);
  renderVerdict(factors, summary);
  renderLedger(factors);
  renderCalendar(calendar, month);
  SEASO = seasonality;
  renderSeasonality();
  renderTrack(track, summary);
  renderNotes(index);
  renderFooter(index, summary);

  $('#seaso-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    SEASO_CUR = btn.dataset.cur;
    document.querySelectorAll('#seaso-toggle button').forEach((b) => b.classList.toggle('active', b === btn));
    renderSeasonality();
  });
})();
