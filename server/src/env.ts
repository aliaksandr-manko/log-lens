import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

for (const file of [path.join(process.cwd(), '.env'), path.join(root, '.env')]) {
  if (existsSync(file)) {
    loadEnv({ path: file });
    break;
  }
}

function databasePath(): string {
  const configured = process.env.DATABASE_PATH;
  if (!configured) return path.join(root, 'data', 'loglens.sqlite');
  if (configured === ':memory:') return configured;
  return path.isAbsolute(configured) ? configured : path.join(root, configured);
}

const port = Number(process.env.PORT ?? 3001);

export const env = {
  port: Number.isFinite(port) && port > 0 ? port : 3001,
  databasePath: databasePath(),
  origins: (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  samplesDir: path.join(root, 'samples'),
  clientDist: path.join(root, 'client', 'dist'),
};
