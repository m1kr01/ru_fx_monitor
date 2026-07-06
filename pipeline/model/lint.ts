/**
 * Objectivity linter — enforcement of data-only mode (rules in data/lint_rules.json).
 * Scans dashboard texts, generated notes and the string fields of data files.
 * Any hit fails the build with file + fragment. Word list lives in the config,
 * scanned file set is documented here and in CLAUDE.md.
 */
import { resolve } from 'node:path';
import { ROOT, DATA_DIR, DOCS_DIR, FACTORS_DIR, NOTES_DIR } from '../lib/paths.ts';
import { readJSON, readText, fileExists, listFiles } from '../lib/io.ts';

interface ForbiddenRule {
  pattern: string;
  hint?: string;
}
interface ConditionalRule {
  pattern: string;
  window: number;
}
interface LintRules {
  version: number;
  forbidden: ForbiddenRule[];
  conditional: ConditionalRule[];
}

export interface Violation {
  file: string;
  rule: string;
  match: string;
  context: string;
  hint?: string;
}

const RULES_PATH = resolve(DATA_DIR, 'lint_rules.json');

function hasDigitNearby(text: string, start: number, end: number, window: number): boolean {
  const from = Math.max(0, start - window);
  const to = Math.min(text.length, end + window);
  return /\d/.test(text.slice(from, to));
}

function ctx(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 45);
  const to = Math.min(text.length, end + 45);
  return text.slice(from, to).replace(/\s+/g, ' ').trim();
}

export function lintText(text: string, file: string, rules: LintRules): Violation[] {
  const out: Violation[] = [];
  for (const r of rules.forbidden) {
    const re = new RegExp(r.pattern, 'giu');
    for (const m of text.matchAll(re)) {
      out.push({ file, rule: r.pattern, match: m[0], context: ctx(text, m.index!, m.index! + m[0].length), hint: r.hint });
    }
  }
  for (const r of rules.conditional) {
    const re = new RegExp(r.pattern, 'giu');
    for (const m of text.matchAll(re)) {
      if (!hasDigitNearby(text, m.index!, m.index! + m[0].length, r.window)) {
        out.push({
          file,
          rule: `${r.pattern} (без числа в ±${r.window} симв.)`,
          match: m[0],
          context: ctx(text, m.index!, m.index! + m[0].length),
        });
      }
    }
  }
  return out;
}

/** Pull every string leaf out of a JSON value (keys with URLs are skipped). */
function jsonStrings(v: unknown, skipKeys = new Set(['url', 'source_url', 'pattern', 'hint'])): string[] {
  const out: string[] = [];
  const walk = (x: unknown, key?: string): void => {
    if (typeof x === 'string') {
      if (!key || !skipKeys.has(key)) out.push(x);
    } else if (Array.isArray(x)) {
      x.forEach((i) => walk(i, key));
    } else if (x && typeof x === 'object') {
      for (const [k, val] of Object.entries(x)) walk(val, k);
    }
  };
  walk(v);
  return out;
}

/** Scanned set (documented in CLAUDE.md): dashboard html/js, methodology, notes, data string fields. */
export function lintAll(): Violation[] {
  const rules = readJSON<LintRules>(RULES_PATH);
  const violations: Violation[] = [];

  const textFiles = [
    resolve(DOCS_DIR, 'index.html'),
    resolve(DOCS_DIR, 'app.js'),
    resolve(DOCS_DIR, 'methodology.html'),
    ...listFiles(NOTES_DIR, '.html').map((f) => resolve(NOTES_DIR, f)),
  ];
  for (const f of textFiles) {
    if (fileExists(f)) violations.push(...lintText(readText(f), f.replace(ROOT + '/', ''), rules));
  }

  const jsonFiles = [
    ...listFiles(FACTORS_DIR, '.json').map((f) => resolve(FACTORS_DIR, f)),
    resolve(DATA_DIR, 'calendar.json'),
    resolve(DATA_DIR, 'track_record.json'),
    resolve(DATA_DIR, 'config.json'),
  ];
  for (const f of jsonFiles) {
    if (!fileExists(f)) continue;
    const joined = jsonStrings(readJSON(f)).join('\n');
    violations.push(...lintText(joined, f.replace(ROOT + '/', ''), rules));
  }

  return violations;
}

export function formatViolations(vs: Violation[]): string {
  return vs
    .map((v) => `  ${v.file}: «${v.match}»${v.hint ? ` [${v.hint}]` : ''}\n    …${v.context}…`)
    .join('\n');
}
