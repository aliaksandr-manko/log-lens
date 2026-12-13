import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { buildBuckets, type Bucket } from './buckets.js';
import type { NormalizedEntry } from './parse.js';
import { prepareReadOnly, SqlRejected } from './sqlGuard.js';

export interface Filters {
  level?: string;
  service?: string;
  from?: string;
  to?: string;
  q?: string;
  fingerprint?: string;
}

export interface SessionRecord {
  id: string;
  name: string;
  createdAt: string;
  entryCount: number;
  unparsed: number;
  sources: string[];
}

export interface EntryRecord {
  id: number;
  ts: string | null;
  level: string;
  service: string | null;
  message: string;
  raw: string;
  fingerprint: string;
  requestId: string | null;
  statusCode: number | null;
  method: string | null;
  path: string | null;
  durationMs: number | null;
  source: string | null;
}

export interface GroupRecord {
  fingerprint: string;
  level: string;
  count: number;
  firstTs: string | null;
  lastTs: string | null;
  example: string;
}

export interface StoredEntry extends NormalizedEntry {
  source: string;
}

type SqlRow = Record<string, string | number | bigint | null | Uint8Array>;

const LEVEL_ORDER = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'unknown'];

function num(value: string | number | bigint | null | Uint8Array | undefined): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value);
  return 0;
}

function str(value: string | number | bigint | null | Uint8Array | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Uint8Array) return null;
  return String(value);
}

function parseSources(value: string | number | bigint | null | Uint8Array | undefined): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function sessionFrom(row: SqlRow): SessionRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: String(row.created_at),
    entryCount: num(row.entry_count),
    unparsed: num(row.unparsed),
    sources: parseSources(row.sources),
  };
}

function entryFrom(row: SqlRow): EntryRecord {
  return {
    id: num(row.id),
    ts: str(row.ts),
    level: String(row.level),
    service: str(row.service),
    message: String(row.message),
    raw: String(row.raw),
    fingerprint: String(row.fingerprint),
    requestId: str(row.request_id),
    statusCode: row.status_code === null || row.status_code === undefined ? null : num(row.status_code),
    method: str(row.method),
    path: str(row.path),
    durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : num(row.duration_ms),
    source: str(row.source),
  };
}

function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function where(sessionId: string, filters: Filters): { clause: string; params: Array<string | number> } {
  const clauses = ['session_id = ?'];
  const params: Array<string | number> = [sessionId];
  if (filters.level) {
    clauses.push('level = ?');
    params.push(filters.level);
  }
  if (filters.service) {
    clauses.push('service = ?');
    params.push(filters.service);
  }
  if (filters.from) {
    clauses.push('ts >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    clauses.push('ts <= ?');
    params.push(filters.to);
  }
  if (filters.q) {
    const pattern = likePattern(filters.q);
    clauses.push(
      "(message LIKE ? ESCAPE '\\' OR IFNULL(request_id, '') LIKE ? ESCAPE '\\' OR IFNULL(path, '') LIKE ? ESCAPE '\\' OR IFNULL(service, '') LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern, pattern);
  }
  if (filters.fingerprint) {
    clauses.push('fingerprint = ?');
    params.push(filters.fingerprint);
  }
  return { clause: clauses.join(' AND '), params };
}

export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 3000');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      entry_count INTEGER NOT NULL DEFAULT 0,
      unparsed INTEGER NOT NULL DEFAULT 0,
      sources TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      source TEXT,
      ts TEXT,
      level TEXT NOT NULL,
      service TEXT,
      message TEXT NOT NULL,
      raw TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      request_id TEXT,
      status_code INTEGER,
      method TEXT,
      path TEXT,
      duration_ms INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_entries_session ON entries(session_id);
    CREATE INDEX IF NOT EXISTS idx_entries_fp ON entries(session_id, fingerprint);
    CREATE INDEX IF NOT EXISTS idx_entries_req ON entries(session_id, request_id);
    CREATE INDEX IF NOT EXISTS idx_entries_ts ON entries(session_id, ts);
  `);
}

const INSERT_ENTRY = `INSERT INTO entries (
  session_id, source, ts, level, service, message, raw, fingerprint, request_id, status_code, method, path, duration_ms
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

function insertEntries(db: DatabaseSync, sessionId: string, entries: StoredEntry[]): void {
  const insert = db.prepare(INSERT_ENTRY);
  for (const entry of entries) {
    insert.run(
      sessionId,
      entry.source,
      entry.ts,
      entry.level,
      entry.service,
      entry.message,
      entry.raw,
      entry.fingerprint,
      entry.requestId,
      entry.statusCode,
      entry.method,
      entry.path,
      entry.durationMs,
    );
  }
}

function mergeSources(current: string, more: string[]): string {
  let prev: string[] = [];
  try {
    const parsed = JSON.parse(current) as unknown;
    if (Array.isArray(parsed)) prev = parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    prev = [];
  }
  const seen = new Set(prev);
  const next = [...prev];
  for (const name of more) {
    if (!seen.has(name)) {
      seen.add(name);
      next.push(name);
    }
  }
  return JSON.stringify(next);
}

export function createSession(db: DatabaseSync, name: string, entries: StoredEntry[], unparsed: number, sources: string[]): SessionRecord {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      'INSERT INTO sessions (id, name, created_at, entry_count, unparsed, sources) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, name, createdAt, entries.length, unparsed, JSON.stringify(sources));
    insertEntries(db, id, entries);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const session = getSession(db, id);
  if (!session) throw new Error('Session was not stored.');
  return session;
}

export function appendToSession(db: DatabaseSync, sessionId: string, entries: StoredEntry[], unparsed: number, sources: string[]): SessionRecord | null {
  const existing = db.prepare('SELECT sources FROM sessions WHERE id = ?').get(sessionId) as SqlRow | undefined;
  if (!existing) return null;
  const merged = mergeSources(String(existing.sources), sources);
  db.exec('BEGIN');
  try {
    insertEntries(db, sessionId, entries);
    db.prepare(
      'UPDATE sessions SET entry_count = entry_count + ?, unparsed = unparsed + ?, sources = ? WHERE id = ?',
    ).run(entries.length, unparsed, merged, sessionId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return getSession(db, sessionId);
}

export function listSessions(db: DatabaseSync): SessionRecord[] {
  const rows = db.prepare('SELECT * FROM sessions ORDER BY created_at DESC').all() as SqlRow[];
  return rows.map(sessionFrom);
}

export function getSession(db: DatabaseSync, id: string): SessionRecord | null {
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SqlRow | undefined;
  return row ? sessionFrom(row) : null;
}

export function deleteSession(db: DatabaseSync, id: string): boolean {
  if (!getSession(db, id)) return false;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM entries WHERE session_id = ?').run(id);
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return true;
}

function facets(db: DatabaseSync, sessionId: string): { services: string[]; levels: string[] } {
  const serviceRows = db.prepare(
    "SELECT DISTINCT service AS service FROM entries WHERE session_id = ? AND service IS NOT NULL AND service != '' ORDER BY service",
  ).all(sessionId) as SqlRow[];
  const levelRows = db.prepare('SELECT DISTINCT level AS level FROM entries WHERE session_id = ?').all(sessionId) as SqlRow[];
  const present = new Set(levelRows.map((row) => String(row.level)));
  return {
    services: serviceRows.map((row) => String(row.service)),
    levels: LEVEL_ORDER.filter((level) => present.has(level)),
  };
}

function groupRows(db: DatabaseSync, clause: string, params: Array<string | number>): GroupRecord[] {
  const rows = db.prepare(
    `SELECT fingerprint, level, COUNT(*) AS n, MIN(ts) AS first_ts, MAX(ts) AS last_ts, MIN(message) AS example
     FROM entries
     WHERE ${clause}
     GROUP BY fingerprint, level
     ORDER BY n DESC, fingerprint ASC
     LIMIT 12`,
  ).all(...params) as SqlRow[];
  return rows.map((row) => ({
    fingerprint: String(row.fingerprint),
    level: String(row.level),
    count: num(row.n),
    firstTs: str(row.first_ts),
    lastTs: str(row.last_ts),
    example: String(row.example),
  }));
}

export interface OverviewRecord {
  total: number;
  byLevel: Record<string, number>;
  firstTs: string | null;
  lastTs: string | null;
  bucketMs: number;
  buckets: Bucket[];
  groups: GroupRecord[];
  statuses: { code: number; count: number }[];
  services: string[];
  levels: string[];
  unparsed: number;
  sources: string[];
  entryCount: number;
  name: string;
}

export function overview(db: DatabaseSync, sessionId: string, filters: Filters): OverviewRecord | null {
  const session = getSession(db, sessionId);
  if (!session) return null;
  const { clause, params } = where(sessionId, filters);
  const total = num((db.prepare(`SELECT COUNT(*) AS n FROM entries WHERE ${clause}`).get(...params) as SqlRow).n);
  const levelRows = db.prepare(`SELECT level, COUNT(*) AS n FROM entries WHERE ${clause} GROUP BY level`).all(...params) as SqlRow[];
  const byLevel: Record<string, number> = {};
  for (const row of levelRows) byLevel[String(row.level)] = num(row.n);
  const span = db.prepare(
    `SELECT MIN(ts) AS first_ts, MAX(ts) AS last_ts FROM entries WHERE ${clause} AND ts IS NOT NULL`,
  ).get(...params) as SqlRow;
  const bucketRows = db.prepare(`SELECT ts, level FROM entries WHERE ${clause} AND ts IS NOT NULL`).all(...params) as SqlRow[];
  const built = buildBuckets(bucketRows.map((row) => ({ ts: String(row.ts), level: String(row.level) })));
  const statusRows = db.prepare(
    `SELECT status_code AS code, COUNT(*) AS n FROM entries WHERE ${clause} AND status_code IS NOT NULL GROUP BY status_code ORDER BY n DESC`,
  ).all(...params) as SqlRow[];

  const groupFilter = where(sessionId, filters);
  if (!filters.level) {
    groupFilter.clause += " AND level IN ('error', 'fatal', 'warn')";
  }

  const facet = facets(db, sessionId);
  return {
    total,
    byLevel,
    firstTs: str(span.first_ts),
    lastTs: str(span.last_ts),
    bucketMs: built.sizeMs,
    buckets: built.buckets,
    groups: groupRows(db, groupFilter.clause, groupFilter.params),
    statuses: statusRows.map((row) => ({ code: num(row.code), count: num(row.n) })),
    services: facet.services,
    levels: facet.levels,
    unparsed: session.unparsed,
    sources: session.sources,
    entryCount: session.entryCount,
    name: session.name,
  };
}

export function listEntries(
  db: DatabaseSync,
  sessionId: string,
  filters: Filters,
  limit: number,
  offset: number,
): { total: number; entries: EntryRecord[]; services: string[]; levels: string[] } | null {
  if (!getSession(db, sessionId)) return null;
  const { clause, params } = where(sessionId, filters);
  const total = num((db.prepare(`SELECT COUNT(*) AS n FROM entries WHERE ${clause}`).get(...params) as SqlRow).n);
  const rows = db.prepare(
    `SELECT * FROM entries WHERE ${clause} ORDER BY COALESCE(ts, '') ASC, id ASC LIMIT ? OFFSET ?`,
  ).all(...params, limit, offset) as SqlRow[];
  const facet = facets(db, sessionId);
  return {
    total,
    entries: rows.map(entryFrom),
    services: facet.services,
    levels: facet.levels,
  };
}

export function traceRequest(db: DatabaseSync, sessionId: string, requestId: string): { entries: EntryRecord[] } | null {
  if (!getSession(db, sessionId)) return null;
  const rows = db.prepare(
    'SELECT * FROM entries WHERE session_id = ? AND request_id = ? ORDER BY COALESCE(ts, \'\') ASC, id ASC',
  ).all(sessionId, requestId) as SqlRow[];
  return { entries: rows.map(entryFrom) };
}

export function statusCounts(db: DatabaseSync, sessionId: string): Map<number, number> | null {
  if (!getSession(db, sessionId)) return null;
  const rows = db.prepare(
    'SELECT status_code AS code, COUNT(*) AS n FROM entries WHERE session_id = ? AND status_code IS NOT NULL GROUP BY status_code',
  ).all(sessionId) as SqlRow[];
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(num(row.code), num(row.n));
  return counts;
}

export interface SummaryParts {
  name: string;
  sources: string[];
  firstTs: string | null;
  lastTs: string | null;
  byLevel: Record<string, number>;
  groups: GroupRecord[];
  statuses: { code: number; count: number }[];
  exampleRequest: { requestId: string; count: number } | null;
}

export function summaryParts(db: DatabaseSync, sessionId: string): SummaryParts | null {
  const session = getSession(db, sessionId);
  if (!session) return null;
  const levelRows = db.prepare(
    'SELECT level, COUNT(*) AS n FROM entries WHERE session_id = ? GROUP BY level',
  ).all(sessionId) as SqlRow[];
  const byLevel: Record<string, number> = {};
  for (const row of levelRows) byLevel[String(row.level)] = num(row.n);
  const span = db.prepare(
    'SELECT MIN(ts) AS first_ts, MAX(ts) AS last_ts FROM entries WHERE session_id = ? AND ts IS NOT NULL',
  ).get(sessionId) as SqlRow;
  const groups = groupRows(db, "session_id = ? AND level IN ('error', 'fatal', 'warn')", [sessionId]);
  const statusRows = db.prepare(
    'SELECT status_code AS code, COUNT(*) AS n FROM entries WHERE session_id = ? AND status_code IS NOT NULL GROUP BY status_code ORDER BY n DESC',
  ).all(sessionId) as SqlRow[];
  const topRequest = db.prepare(
    `SELECT request_id, COUNT(*) AS n
     FROM entries
     WHERE session_id = ? AND request_id IS NOT NULL AND request_id != '' AND level IN ('error', 'fatal')
     GROUP BY request_id
     ORDER BY n DESC, request_id ASC
     LIMIT 1`,
  ).get(sessionId) as SqlRow | undefined;

  let exampleRequest: { requestId: string; count: number } | null = null;
  if (topRequest?.request_id) {
    const requestId = String(topRequest.request_id);
    const countRow = db.prepare(
      'SELECT COUNT(*) AS n FROM entries WHERE session_id = ? AND request_id = ?',
    ).get(sessionId, requestId) as SqlRow;
    exampleRequest = { requestId, count: num(countRow.n) };
  }

  return {
    name: session.name,
    sources: session.sources,
    firstTs: str(span.first_ts),
    lastTs: str(span.last_ts),
    byLevel,
    groups,
    statuses: statusRows.map((row) => ({ code: num(row.code), count: num(row.n) })),
    exampleRequest,
  };
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, string | number | null>[];
  truncated: boolean;
  elapsedMs: number;
}

function plainCell(value: string | number | bigint | null | Uint8Array): string | number | null {
  if (value === null) return null;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return null;
  return value;
}

export function runQuery(db: DatabaseSync, sql: string, sessionId: string | null): QueryResult {
  const prepared = prepareReadOnly(sql);
  if (prepared.usesSession && !sessionId) {
    throw new SqlRejected('Pick a session before running a query that uses $session.');
  }

  let statement;
  try {
    statement = db.prepare(prepared.sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Query failed.';
    throw new SqlRejected(message);
  }

  const started = performance.now();
  let rawRows: SqlRow[];
  try {
    rawRows = (
      prepared.usesSession ? statement.all({ $session: sessionId }) : statement.all()
    ) as SqlRow[];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Query failed.';
    throw new SqlRejected(message);
  }
  const elapsedMs = Math.max(0, Math.round(performance.now() - started));
  const truncated = rawRows.length > 200;
  const sliced = truncated ? rawRows.slice(0, 200) : rawRows;
  const columns = statement.columns().map((column) => column.name);
  const rows = sliced.map((row) => {
    const out: Record<string, string | number | null> = {};
    for (const column of columns) {
      const value = row[column];
      out[column] = value === undefined ? null : plainCell(value);
    }
    return out;
  });
  return { columns, rows, truncated, elapsedMs };
}
