const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function fromEpoch(digits: string): string | null {
  if (!/^\d{10}$/.test(digits) && !/^\d{13}$/.test(digits)) return null;
  const raw = Number(digits);
  const ms = digits.length === 10 ? raw * 1000 : raw;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function fromNginx(value: string): string | null {
  const match = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})(?:\s+([+-]\d{4}))?$/.exec(value);
  if (!match) return null;
  const month = MONTHS[match[2].toLowerCase()];
  if (month === undefined) return null;
  const tz = match[7] ? `${match[7].slice(0, 3)}:${match[7].slice(3)}` : 'Z';
  const iso = `${match[3]}-${pad(month + 1)}-${pad(Number(match[1]))}T${match[4]}:${match[5]}:${match[6]}${tz}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function parseTimestamp(input: string): string | null {
  const value = input.trim();
  if (!value) return null;

  const epoch = fromEpoch(value);
  if (epoch) return epoch;

  const nginx = fromNginx(value);
  if (nginx) return nginx;

  const normalized = value.replace(',', '.').replace(' ', 'T');
  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized) ? normalized : `${normalized}Z`;
  const date = new Date(withZone);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function formatUtc(ts: string | null): string {
  if (!ts) return 'unknown';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return ts;
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
}
