import { fingerprintAccess, fingerprintMessage } from './fingerprint.js';
import { parseTimestamp } from './time.js';

export type LogFormat = 'jsonl' | 'access' | 'plain';

export interface NormalizedEntry {
  ts: string | null;
  level: string;
  service: string | null;
  message: string;
  raw: string;
  requestId: string | null;
  statusCode: number | null;
  method: string | null;
  path: string | null;
  durationMs: number | null;
  fingerprint: string;
  unparsed: boolean;
}

export interface ParsedFile {
  format: LogFormat;
  entries: NormalizedEntry[];
  unparsed: number;
}

export const FORMAT_LABEL: Record<LogFormat, string> = {
  jsonl: 'JSON lines',
  access: 'nginx/apache access log',
  plain: 'plain text',
};

const ACCESS = /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Za-z]+)\s+(\S+)\s+([^"]+)"\s+(\d{3})\s+(\S+)\s+"([^"]*)"\s+"([^"]*)"(.*)$/;
const PLAIN = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})?)\s+(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL|CRIT)\s+([\s\S]+)$/i;
const REQUEST_ID = /(?:request[\s_-]?id|req[\s_-]?id|trace[\s_-]?id|correlation[\s_-]?id)[=:\s]+([A-Za-z0-9._-]{4,80})/i;

const TIME_KEYS = ['timestamp', 'ts', 'time', '@timestamp', 'datetime', 'date'];
const LEVEL_KEYS = ['level', 'severity', 'lvl'];
const MESSAGE_KEYS = ['message', 'msg', 'error', 'text'];
const SERVICE_KEYS = ['service', 'app', 'application', 'logger', 'component'];
const REQUEST_KEYS = ['requestId', 'request_id', 'reqId', 'req_id', 'traceId', 'trace_id', 'correlationId', 'correlation_id'];
const STATUS_KEYS = ['status', 'statusCode', 'status_code', 'httpStatus', 'http_status'];
const DURATION_MS_KEYS = ['durationMs', 'duration_ms', 'elapsedMs', 'elapsed_ms', 'duration'];
const DURATION_SEC_KEYS = ['durationSec', 'duration_sec', 'response_time', 'request_time'];

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…`;
}

function normalizeLevel(input: string | null, status: number | null): string {
  if (input) {
    const key = input.toLowerCase();
    const mapped: Record<string, string> = {
      warning: 'warn',
      warn: 'warn',
      error: 'error',
      err: 'error',
      fatal: 'fatal',
      critical: 'fatal',
      crit: 'fatal',
      info: 'info',
      information: 'info',
      debug: 'debug',
      trace: 'trace',
    };
    if (mapped[key]) return mapped[key];
  }
  if (status !== null) {
    if (status >= 500) return 'error';
    if (status >= 400) return 'warn';
    return 'info';
  }
  return input ? 'unknown' : 'info';
}

function levelFromStatus(status: number): string {
  if (status >= 500) return 'error';
  if (status >= 400) return 'warn';
  return 'info';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = obj[key];
    const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function pickTime(obj: Record<string, unknown>): string | null {
  for (const key of TIME_KEYS) {
    const value = obj[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      const ms = value > 1e12 ? value : value > 1e9 ? value * 1000 : NaN;
      if (!Number.isNaN(ms)) {
        const date = new Date(ms);
        if (!Number.isNaN(date.getTime())) return date.toISOString();
      }
    }
    if (typeof value === 'string') {
      const parsed = parseTimestamp(value);
      if (parsed) return parsed;
    }
  }
  return null;
}

function pickStatus(obj: Record<string, unknown>): number | null {
  const raw = pickString(obj, STATUS_KEYS);
  if (!raw) return null;
  const status = Number(raw);
  if (!Number.isInteger(status) || status < 100 || status > 599) return null;
  return status;
}

function requestIdFromMessage(message: string): string | null {
  const match = REQUEST_ID.exec(message);
  return match ? match[1] : null;
}

function readTail(tail: string): { requestId: string | null; durationMs: number | null } {
  const text = tail.trim();
  if (!text) return { requestId: null, durationMs: null };

  const kvId = /(?:request_id|req_id|rid)=([A-Za-z0-9._-]+)/i.exec(text);
  const kvRt = /\brt=([0-9.]+)/i.exec(text);
  if (kvId || kvRt) {
    const seconds = kvRt ? Number(kvRt[1]) : NaN;
    return {
      requestId: kvId?.[1] ?? null,
      durationMs: Number.isFinite(seconds) ? Math.round(seconds * 1000) : null,
    };
  }

  const quoted = /^"([^"]+)"\s+([0-9.]+)$/.exec(text);
  if (!quoted) return { requestId: null, durationMs: null };
  const seconds = Number(quoted[2]);
  return {
    requestId: quoted[1],
    durationMs: Number.isFinite(seconds) ? Math.round(seconds * 1000) : null,
  };
}

function finish(entry: Omit<NormalizedEntry, 'fingerprint' | 'requestId'> & { requestId: string | null }): NormalizedEntry {
  const requestId = entry.requestId ?? requestIdFromMessage(entry.message);
  const fingerprint = entry.method && entry.path && entry.statusCode
    ? fingerprintAccess(entry.method, entry.path, entry.statusCode)
    : fingerprintMessage(entry.message);
  return {
    ...entry,
    message: clip(entry.message, 2000),
    raw: clip(entry.raw, 4000),
    requestId,
    fingerprint,
  };
}

function unparsed(raw: string): NormalizedEntry {
  const message = clip(raw.trim(), 2000);
  return {
    ts: null,
    level: 'unknown',
    service: null,
    message,
    raw: clip(raw.trim(), 4000),
    requestId: null,
    statusCode: null,
    method: null,
    path: null,
    durationMs: null,
    fingerprint: fingerprintMessage(message),
    unparsed: true,
  };
}

export function looksLikeAccess(line: string): boolean {
  return ACCESS.test(line);
}

export function looksLikeJson(line: string): boolean {
  if (!line.startsWith('{')) return false;
  try {
    return asRecord(JSON.parse(line)) !== null;
  } catch {
    return false;
  }
}

export function looksLikePlain(line: string): boolean {
  return PLAIN.test(line);
}

function parseAccess(line: string): NormalizedEntry | null {
  const match = ACCESS.exec(line);
  if (!match) return null;
  const method = match[3].toUpperCase();
  const rawPath = match[4];
  const route = rawPath.split('?')[0];
  const status = Number(match[6]);
  const tail = readTail(match[10] ?? '');
  const message = `${method} ${route} -> ${status}`;
  return finish({
    ts: parseTimestamp(match[2]),
    level: levelFromStatus(status),
    service: 'edge',
    message,
    raw: line,
    requestId: tail.requestId,
    statusCode: status,
    method,
    path: route,
    durationMs: tail.durationMs,
    unparsed: false,
  });
}

function parseJson(line: string): NormalizedEntry | null {
  if (!line.startsWith('{')) return null;
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  const obj = asRecord(value);
  if (!obj) return null;

  const statusCode = pickStatus(obj);
  const levelName = pickString(obj, LEVEL_KEYS);
  const message = pickString(obj, MESSAGE_KEYS) ?? line;
  const ms = pickNumber(obj, DURATION_MS_KEYS);
  const seconds = pickNumber(obj, DURATION_SEC_KEYS);
  const durationMs = ms !== null ? Math.round(ms) : seconds !== null ? Math.round(seconds * 1000) : null;
  const method = pickString(obj, ['method', 'httpMethod', 'http_method']);
  const path = pickString(obj, ['path', 'url', 'route']);
  const route = path ? path.split('?')[0] : null;

  return finish({
    ts: pickTime(obj),
    level: normalizeLevel(levelName, statusCode),
    service: pickString(obj, SERVICE_KEYS),
    message,
    raw: line,
    requestId: pickString(obj, REQUEST_KEYS),
    statusCode,
    method: method ? method.toUpperCase() : null,
    path: route,
    durationMs,
    unparsed: false,
  });
}

function parsePlain(line: string): NormalizedEntry | null {
  const match = PLAIN.exec(line);
  if (!match) return null;
  const rest = match[3];
  let service: string | null = null;
  let message = rest.trim();
  const bracket = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(rest);
  if (bracket) {
    service = bracket[1].trim() || null;
    message = bracket[2].trim();
  } else {
    const word = /^([A-Za-z][\w.-]{0,40})\s+[-:]\s+([\s\S]*)$/.exec(rest);
    if (word) {
      service = word[1];
      message = word[2].trim();
    }
  }
  return finish({
    ts: parseTimestamp(match[1]),
    level: normalizeLevel(match[2], null),
    service,
    message,
    raw: line,
    requestId: null,
    statusCode: null,
    method: null,
    path: null,
    durationMs: null,
    unparsed: false,
  });
}

const PARSERS: Record<LogFormat, (line: string) => NormalizedEntry | null> = {
  jsonl: parseJson,
  access: parseAccess,
  plain: parsePlain,
};

export function detectFormat(text: string): LogFormat {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 25);
  let json = 0;
  let access = 0;
  let plain = 0;
  for (const line of lines) {
    if (looksLikeAccess(line)) access += 1;
    else if (looksLikeJson(line)) json += 1;
    else if (looksLikePlain(line)) plain += 1;
  }
  if (access > 0 && access >= json && access >= plain) return 'access';
  if (json > 0 && json >= plain) return 'jsonl';
  return 'plain';
}

export function parseLog(text: string): ParsedFile {
  const format = detectFormat(text);
  const order: LogFormat[] = [];
  for (const candidate of [format, 'jsonl', 'access', 'plain'] as const) {
    if (!order.includes(candidate)) order.push(candidate);
  }
  const entries: NormalizedEntry[] = [];
  let unparsedCount = 0;

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: NormalizedEntry | null = null;
    for (const candidate of order) {
      parsed = PARSERS[candidate](trimmed);
      if (parsed) break;
    }
    if (!parsed) {
      parsed = unparsed(trimmed);
      unparsedCount += 1;
    }
    entries.push(parsed);
  }

  return { format, entries, unparsed: unparsedCount };
}
