import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  copyFileSync,
  statSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

export function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export function readJSON<T = unknown>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

export function readJSONor<T>(path: string, fallback: T): T {
  try {
    return readJSON<T>(path);
  } catch {
    return fallback;
  }
}

export function writeJSON(path: string, data: unknown): void {
  ensureDir(dirname(path));
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function writeText(path: string, text: string): void {
  ensureDir(dirname(path));
  writeFileSync(path, text, 'utf8');
}

export function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

export function fileExists(path: string): boolean {
  return existsSync(path);
}

export function listFiles(dir: string, ext?: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => (ext ? f.endsWith(ext) : true))
    .sort();
}

export function copyInto(srcFile: string, destDir: string): void {
  ensureDir(destDir);
  const base = srcFile.split('/').pop()!;
  copyFileSync(srcFile, resolve(destDir, base));
}

export function mtimeISO(path: string): string | null {
  try {
    return statSync(path).mtime.toISOString();
  } catch {
    return null;
  }
}
