import { resolve } from 'node:path';
import { CACHE_DIR } from './paths.ts';
import { ensureDir, fileExists, readJSONor, writeJSON } from './io.ts';

interface Entry<T> {
  at: number;
  ttlMs: number;
  value: T;
}

function keyToPath(key: string): string {
  const safe = key.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 180);
  return resolve(CACHE_DIR, `${safe}.json`);
}

export function cacheGet<T>(key: string): T | null {
  const path = keyToPath(key);
  if (!fileExists(path)) return null;
  const e = readJSONor<Entry<T> | null>(path, null);
  if (!e) return null;
  if (e.ttlMs > 0 && Date.now() - e.at > e.ttlMs) return null;
  return e.value;
}

export function cacheSet<T>(key: string, value: T, ttlMs = 0): void {
  ensureDir(CACHE_DIR);
  const entry: Entry<T> = { at: Date.now(), ttlMs, value };
  writeJSON(keyToPath(key), entry);
}

/** Return cached value if fresh, else run producer and cache it. */
export async function cached<T>(
  key: string,
  ttlMs: number,
  producer: () => Promise<T>,
): Promise<T> {
  const hit = cacheGet<T>(key);
  if (hit !== null) return hit;
  const value = await producer();
  cacheSet(key, value, ttlMs);
  return value;
}
