export interface Session {
  id: string;
  name: string;
  createdAt: string;
  entryCount: number;
  unparsed: number;
  sources: string[];
}

export interface FileStat {
  name: string;
  format: string;
  formatLabel: string;
  lines: number;
  unparsed: number;
}

export interface ImportResult {
  session: Session;
  files: FileStat[];
}

export interface Bucket {
  start: string;
  error: number;
  warn: number;
  info: number;
}

export interface Group {
  fingerprint: string;
  level: string;
  count: number;
  firstTs: string | null;
  lastTs: string | null;
  example: string;
}

export interface Overview {
  total: number;
  byLevel: Record<string, number>;
  firstTs: string | null;
  lastTs: string | null;
  bucketMs: number;
  buckets: Bucket[];
  groups: Group[];
  statuses: { code: number; count: number }[];
  services: string[];
  levels: string[];
  unparsed: number;
  sources: string[];
  entryCount: number;
  name: string;
}

export interface Entry {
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

export interface EntryPage {
  total: number;
  entries: Entry[];
  services: string[];
  levels: string[];
}

export interface StatusInfo {
  code: number;
  title: string;
  meaning: string;
  causes: string[];
  steps: string[];
  seen?: number;
}

export interface SavedQuery {
  id: string;
  name: string;
  sql: string;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, string | number | null>[];
  truncated: boolean;
  elapsedMs: number;
}

export type Tab = 'ingest' | 'overview' | 'lines' | 'status' | 'trace' | 'sql' | 'escalation';
