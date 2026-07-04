/**
 * Deterministic HTTP helper: retries with backoff, timeout, cp1251 decoding.
 * Must behave identically locally and in GitHub Actions — no secrets, no auth.
 */

export interface FetchOpts {
  retries?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
  /** Text encoding to decode the body with (e.g. 'windows-1251' for CBR XML). */
  encoding?: string;
  method?: string;
  body?: string;
}

const DEFAULT_UA =
  'ru-fx-monitor/0.1 (+https://github.com/; research/educational; contact via repo)';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function once(url: string, opts: FetchOpts): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      body: opts.body,
      headers: {
        'User-Agent': DEFAULT_UA,
        Accept: '*/*',
        ...opts.headers,
      },
    });
    if (!res.ok) {
      const retriable = res.status === 429 || res.status >= 500;
      const err = new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
      (err as any).retriable = retriable;
      throw err;
    }
    if (opts.encoding) {
      const buf = await res.arrayBuffer();
      return new TextDecoder(opts.encoding).decode(buf);
    }
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const retries = opts.retries ?? 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await once(url, opts);
    } catch (err) {
      lastErr = err;
      // Retry unless the error is explicitly marked non-retriable (a definitive 4xx).
      // Network errors and AbortError carry no flag -> retriable.
      const retriable = (err as any)?.retriable !== false;
      if (attempt === retries || !retriable) break;
      const backoff = Math.min(500 * 2 ** attempt, 4000);
      await sleep(backoff);
    }
  }
  throw lastErr;
}

export async function fetchJSON<T = unknown>(url: string, opts: FetchOpts = {}): Promise<T> {
  const txt = await fetchText(url, opts);
  return JSON.parse(txt) as T;
}
