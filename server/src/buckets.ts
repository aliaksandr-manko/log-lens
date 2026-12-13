export interface BucketRow {
  ts: string;
  level: string;
}

export interface Bucket {
  start: string;
  error: number;
  warn: number;
  info: number;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function bucketSizeMs(spanMs: number): number {
  if (spanMs <= 3 * HOUR) return MINUTE;
  if (spanMs <= 3 * DAY) return HOUR;
  return DAY;
}

function emptyBucket(): { error: number; warn: number; info: number } {
  return { error: 0, warn: 0, info: 0 };
}

export function buildBuckets(rows: BucketRow[]): { sizeMs: number; buckets: Bucket[] } {
  const times = rows
    .map((row) => Date.parse(row.ts))
    .filter((value) => !Number.isNaN(value));
  if (times.length === 0) return { sizeMs: MINUTE, buckets: [] };

  const min = Math.min(...times);
  const max = Math.max(...times);
  const sizeMs = bucketSizeMs(Math.max(max - min, 1));
  const start = Math.floor(min / sizeMs) * sizeMs;
  const slots = new Map<number, { error: number; warn: number; info: number }>();
  for (let cursor = start; cursor <= max; cursor += sizeMs) {
    slots.set(cursor, emptyBucket());
  }

  for (const row of rows) {
    const time = Date.parse(row.ts);
    if (Number.isNaN(time)) continue;
    const slot = slots.get(Math.floor(time / sizeMs) * sizeMs);
    if (!slot) continue;
    if (row.level === 'error' || row.level === 'fatal') slot.error += 1;
    else if (row.level === 'warn') slot.warn += 1;
    else slot.info += 1;
  }

  const buckets = [...slots.entries()].map(([time, counts]) => ({
    start: new Date(time).toISOString(),
    ...counts,
  }));
  return { sizeMs, buckets };
}
