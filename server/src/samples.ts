import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const SAMPLE_SESSION_NAME = 'Clinic gateway — 12 Mar 2026';

export function loadSampleFiles(dir: string): { name: string; text: string }[] {
  const names = readdirSync(dir)
    .filter((name) => /\.(log|jsonl|txt)$/i.test(name))
    .sort();
  return names.map((name) => ({
    name,
    text: readFileSync(path.join(dir, name), 'utf8'),
  }));
}
