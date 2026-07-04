/**
 * Bank of Russia (ЦБ РФ) connector — deterministic, no secrets.
 *   - official daily FX rates  (XML_daily.asp, windows-1251)
 *   - key rate                 (DailyInfoWebServ SOAP: KeyRate)
 *   - RUONIA                    (SOAP: Ruonia, best-effort)
 *   - historical dynamics       (XML_dynamic.asp) — used by the seasonality builder
 *
 * Docs: https://www.cbr.ru/development/SXML/
 */
import { XMLParser } from 'fast-xml-parser';
import { fetchText } from '../lib/http.ts';
import { parseRuNumber, cbrDate, warn } from '../lib/util.ts';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

const DAILY_URL = 'https://www.cbr.ru/scripts/XML_daily.asp';
const DYNAMIC_URL = 'https://www.cbr.ru/scripts/XML_dynamic.asp';
const SOAP_URL = 'https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx';

// CBR internal currency codes
export const VAL = { USD: 'R01235', EUR: 'R01239', CNY: 'R01375' } as const;

export interface RatePoint {
  code: string;
  value: number; // rate per 1 unit (VunitRate)
  date: string; // YYYY-MM-DD (effective date of the rate)
  name: string;
}

function ddmmyyyyToISO(s: string): string {
  // "03.07.2026" | "03/07/2026" -> "2026-07-03"
  const [d, m, y] = s.split(/[./]/);
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/** Official daily rates, keyed by CharCode (USD, EUR, CNY, ...). */
export async function fetchDailyRates(): Promise<Record<string, RatePoint>> {
  const xml = await fetchText(DAILY_URL, { encoding: 'windows-1251' });
  const obj: any = parser.parse(xml);
  const dateAttr: string = obj?.ValCurs?.['@_Date'] ?? '';
  const iso = dateAttr ? ddmmyyyyToISO(dateAttr) : '';
  const valutes: any[] = [].concat(obj?.ValCurs?.Valute ?? []);
  const out: Record<string, RatePoint> = {};
  for (const v of valutes) {
    const code = String(v.CharCode);
    out[code] = {
      code,
      value: parseRuNumber(String(v.VunitRate ?? v.Value)),
      date: iso,
      name: String(v.Name ?? ''),
    };
  }
  return out;
}

function soapEnvelope(method: string, params: Record<string, string>): string {
  const inner = Object.entries(params)
    .map(([k, v]) => `<${k}>${v}</${k}>`)
    .join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
    ' xmlns:xsd="http://www.w3.org/2001/XMLSchema"' +
    ' xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${method} xmlns="http://web.cbr.ru/">${inner}</${method}></soap:Body>` +
    '</soap:Envelope>'
  );
}

async function soapCall(method: string, params: Record<string, string>): Promise<string> {
  return fetchText(SOAP_URL, {
    method: 'POST',
    body: soapEnvelope(method, params),
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: `"http://web.cbr.ru/${method}"`,
    },
  });
}

/** Latest key rate. Returns null (best-effort) if the SOAP service is unreachable. */
export async function fetchKeyRate(): Promise<{ value: number; date: string } | null> {
  try {
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - 40);
    const iso = (d: Date) => cbrDate(d).split('/').reverse().join('-'); // dd/mm/yyyy -> yyyy-mm-dd
    const xml = await soapCall('KeyRate', { fromDate: iso(from), ToDate: iso(to) });
    const rows = [...xml.matchAll(/<DT>([^<]+)<\/DT>\s*<Rate>([^<]+)<\/Rate>/g)];
    if (!rows.length) return null;
    // pick the row with the max date
    let best = rows[0];
    for (const r of rows) if (r[1] > best[1]) best = r;
    return { value: parseRuNumber(best[2]), date: best[1].slice(0, 10) };
  } catch (e) {
    warn('cbr', `key rate unavailable: ${(e as Error).message}`);
    return null;
  }
}

/** Latest RUONIA (overnight ruble rate). Best-effort. */
export async function fetchRuonia(): Promise<{ value: number; date: string } | null> {
  try {
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - 20);
    const iso = (d: Date) => cbrDate(d).split('/').reverse().join('-');
    const xml = await soapCall('Ruonia', { fromDate: iso(from), ToDate: iso(to) });
    const rows = [...xml.matchAll(/<D0>([^<]+)<\/D0>\s*<ruo>([^<]+)<\/ruo>/g)];
    if (!rows.length) return null;
    let best = rows[0];
    for (const r of rows) if (r[1] > best[1]) best = r;
    return { value: parseRuNumber(best[2]), date: best[1].slice(0, 10) };
  } catch (e) {
    warn('cbr', `ruonia unavailable: ${(e as Error).message}`);
    return null;
  }
}

export interface DynPoint {
  date: string; // YYYY-MM-DD
  value: number; // per 1 unit
}

/** Historical daily series for one currency (used by the seasonality builder). */
export async function fetchDynamics(valCode: string, from: Date, to: Date): Promise<DynPoint[]> {
  const url = `${DYNAMIC_URL}?date_req1=${cbrDate(from)}&date_req2=${cbrDate(to)}&VAL_NM_RQ=${valCode}`;
  const xml = await fetchText(url, { encoding: 'windows-1251' });
  const obj: any = parser.parse(xml);
  const records: any[] = [].concat(obj?.ValCurs?.Record ?? []);
  return records.map((r) => ({
    date: ddmmyyyyToISO(String(r['@_Date'])),
    value: parseRuNumber(String(r.VunitRate ?? r.Value)),
  }));
}
