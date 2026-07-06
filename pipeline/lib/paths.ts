import { resolve } from 'node:path';

// npm scripts run from the repo root, so cwd is a reliable anchor.
export const ROOT = process.cwd();

export const DATA_DIR = resolve(ROOT, 'data');
export const FACTORS_DIR = resolve(DATA_DIR, 'factors');
export const NOTES_DIR = resolve(DATA_DIR, 'notes');

export const DOCS_DIR = resolve(ROOT, 'docs');
export const DOCS_DATA_DIR = resolve(DOCS_DIR, 'data');
export const DOCS_NOTES_DIR = resolve(DOCS_DIR, 'notes');

export const CACHE_DIR = resolve(ROOT, 'pipeline', '.cache');

export const LATEST_JSON = resolve(DATA_DIR, 'latest.json');
export const CALENDAR_JSON = resolve(DATA_DIR, 'calendar.json');
export const SEASONALITY_JSON = resolve(DATA_DIR, 'seasonality.json');
export const TRACK_RECORD_JSON = resolve(DATA_DIR, 'track_record.json');
export const CONFIG_JSON = resolve(DATA_DIR, 'config.json');
export const SUMMARY_JSON = resolve(DATA_DIR, 'summary.json');
export const OIL_CACHE_JSON = resolve(DATA_DIR, 'oil_cache.json');

export const factorsPath = (month: string) => resolve(FACTORS_DIR, `${month}.json`);
export const notePath = (month: string) => resolve(NOTES_DIR, `${month}.html`);
