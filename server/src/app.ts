import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  appendToSession,
  createSession,
  deleteSession,
  getSession,
  listEntries,
  listSessions,
  overview,
  runQuery,
  statusCounts,
  summaryParts,
  traceRequest,
  type Filters,
  type StoredEntry,
} from './db.js';
import { FORMAT_LABEL, parseLog, type LogFormat } from './parse.js';
import { SAVED_QUERIES, TABLE_NOTES } from './queries.js';
import { loadSampleFiles, SAMPLE_SESSION_NAME } from './samples.js';
import { SqlRejected } from './sqlGuard.js';
import { explainStatus, listStatuses } from './statuses.js';
import { buildSummary } from './summary.js';

const MAX_CHARS = 8 * 1024 * 1024;
const MAX_LINES = 30_000;
const LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'unknown']);

interface IncomingFile {
  name: string;
  text: string;
}

interface FileStat {
  name: string;
  format: LogFormat;
  formatLabel: string;
  lines: number;
  unparsed: number;
}

function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
}

function textField(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function readIncoming(body: unknown): { name?: string; files: IncomingFile[] } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Send JSON with a files array.' };
  const record = body as { name?: unknown; files?: unknown };
  if (!Array.isArray(record.files) || record.files.length === 0) {
    return { error: 'Add at least one file or some pasted text.' };
  }
  if (record.files.length > 10) return { error: 'Import up to 10 files at a time.' };

  const files: IncomingFile[] = [];
  let chars = 0;
  let lines = 0;
  for (const file of record.files) {
    if (!file || typeof file !== 'object') return { error: 'Each file needs a text field.' };
    const text = (file as { text?: unknown }).text;
    if (typeof text !== 'string') return { error: 'Each file needs a text field.' };
    const rawName = (file as { name?: unknown }).name;
    const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim().slice(0, 120) : 'paste.log';
    chars += text.length;
    if (chars > MAX_CHARS) {
      return { error: 'These files are over 8 MB combined. Split them and import the part you need.' };
    }
    lines += text.split(/\r?\n/).length;
    if (lines > MAX_LINES) {
      return { error: 'That is more than 30,000 lines. Split the log and import the window you are investigating.' };
    }
    files.push({ name, text });
  }
  return { name: textField(record.name, 120), files };
}

function parseIncoming(files: IncomingFile[]): { entries: StoredEntry[]; stats: FileStat[]; unparsed: number } {
  const entries: StoredEntry[] = [];
  const stats: FileStat[] = [];
  let unparsed = 0;
  for (const file of files) {
    const parsed = parseLog(file.text);
    unparsed += parsed.unparsed;
    for (const entry of parsed.entries) entries.push({ ...entry, source: file.name });
    stats.push({
      name: file.name,
      format: parsed.format,
      formatLabel: FORMAT_LABEL[parsed.format],
      lines: parsed.entries.length,
      unparsed: parsed.unparsed,
    });
  }
  return { entries, stats, unparsed };
}

function filtersFrom(query: Request['query']): Filters {
  const level = textField(query.level, 20);
  return {
    level: level && LEVELS.has(level) ? level : undefined,
    service: textField(query.service, 80),
    from: textField(query.from, 40),
    to: textField(query.to, 40),
    q: textField(query.q, 200),
    fingerprint: textField(query.fingerprint, 180),
  };
}

function sessionIdParam(req: Request): string {
  const value = req.params.id;
  return Array.isArray(value) ? value[0] : value;
}

export function createApp(
  db: DatabaseSync,
  options?: { samplesDir?: string; clientDist?: string; origins?: string[] },
): Express {
  const samplesDir = options?.samplesDir ?? path.join(repoRoot(), 'samples');
  const clientDist = options?.clientDist ?? path.join(repoRoot(), 'client', 'dist');
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: options?.origins ?? ['http://localhost:5173'] }));
  app.use(express.json({ limit: '12mb' }));

  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/statuses', (req, res) => {
    const sessionId = textField(req.query.sessionId, 80);
    let counts = new Map<number, number>();
    if (sessionId) {
      const found = statusCounts(db, sessionId);
      if (!found) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      counts = found;
    }
    const known = new Set(listStatuses().map((status) => status.code));
    const statuses = listStatuses().map((status) => ({ ...status, seen: counts.get(status.code) ?? 0 }));
    for (const [code, seen] of counts) {
      if (!known.has(code)) statuses.push({ ...explainStatus(code), seen });
    }
    statuses.sort((a, b) => a.code - b.code);
    res.json({ statuses });
  });

  router.get('/statuses/:code', (req, res) => {
    const raw = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
    if (!/^\d{3}$/.test(raw)) {
      res.status(400).json({ error: 'Status code has to be a three-digit number.' });
      return;
    }
    const code = Number(raw);
    if (code < 100 || code > 599) {
      res.status(400).json({ error: 'Status code has to be between 100 and 599.' });
      return;
    }
    res.json(explainStatus(code));
  });

  router.get('/queries', (_req, res) => {
    res.json({ queries: SAVED_QUERIES, tables: TABLE_NOTES });
  });

  router.post('/query', (req, res) => {
    const body = req.body as { sql?: unknown; sessionId?: unknown };
    if (typeof body?.sql !== 'string') {
      res.status(400).json({ error: 'Send a sql string.' });
      return;
    }
    const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : null;
    if (sessionId && !getSession(db, sessionId)) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    try {
      res.json(runQuery(db, body.sql, sessionId));
    } catch (error) {
      if (error instanceof SqlRejected) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  router.get('/sessions', (_req, res) => {
    res.json({ sessions: listSessions(db) });
  });

  router.post('/sample', (_req, res) => {
    let files: IncomingFile[];
    try {
      files = loadSampleFiles(samplesDir);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Sample files are not available on this server.' });
      return;
    }
    if (files.length === 0) {
      res.status(500).json({ error: 'Sample files are not available on this server.' });
      return;
    }
    const parsed = parseIncoming(files);
    const session = createSession(db, SAMPLE_SESSION_NAME, parsed.entries, parsed.unparsed, files.map((file) => file.name));
    res.status(201).json({ session, files: parsed.stats });
  });

  router.post('/sessions', (req, res) => {
    const incoming = readIncoming(req.body);
    if ('error' in incoming) {
      res.status(400).json({ error: incoming.error });
      return;
    }
    const parsed = parseIncoming(incoming.files);
    if (parsed.entries.length === 0) {
      res.status(400).json({ error: 'Nothing to parse. The file looks empty.' });
      return;
    }
    const fallback = incoming.files.length === 1 ? incoming.files[0].name.replace(/\.[^.]+$/, '') : 'Imported log';
    const session = createSession(
      db,
      incoming.name ?? fallback,
      parsed.entries,
      parsed.unparsed,
      incoming.files.map((file) => file.name),
    );
    res.status(201).json({ session, files: parsed.stats });
  });

  router.post('/sessions/:id/files', (req, res) => {
    const incoming = readIncoming(req.body);
    if ('error' in incoming) {
      res.status(400).json({ error: incoming.error });
      return;
    }
    const parsed = parseIncoming(incoming.files);
    if (parsed.entries.length === 0) {
      res.status(400).json({ error: 'Nothing to parse. The file looks empty.' });
      return;
    }
    const session = appendToSession(
      db,
      sessionIdParam(req),
      parsed.entries,
      parsed.unparsed,
      incoming.files.map((file) => file.name),
    );
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json({ session, files: parsed.stats });
  });

  router.get('/sessions/:id', (req, res) => {
    const session = getSession(db, sessionIdParam(req));
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json(session);
  });

  router.delete('/sessions/:id', (req, res) => {
    if (!deleteSession(db, sessionIdParam(req))) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.get('/sessions/:id/overview', (req, res) => {
    const data = overview(db, sessionIdParam(req), filtersFrom(req.query));
    if (!data) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json(data);
  });

  router.get('/sessions/:id/entries', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const data = listEntries(db, sessionIdParam(req), filtersFrom(req.query), limit, offset);
    if (!data) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json(data);
  });

  router.get('/sessions/:id/trace', (req, res) => {
    const requestId = textField(req.query.requestId, 120);
    if (!requestId) {
      res.status(400).json({ error: 'Enter a request id.' });
      return;
    }
    const data = traceRequest(db, sessionIdParam(req), requestId);
    if (!data) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const services = [...new Set(data.entries.map((entry) => entry.service).filter((service): service is string => Boolean(service)))];
    res.json({ requestId, entries: data.entries, services });
  });

  router.get('/sessions/:id/summary', (req, res) => {
    const parts = summaryParts(db, sessionIdParam(req));
    if (!parts) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const caseNumber = textField(req.query.case, 40);
    const built = buildSummary({ ...parts, sessionName: parts.name, caseNumber });
    res.json(built);
  });

  app.use('/api', router);

  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      if (!req.accepts('html')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const tooLarge = typeof error === 'object' && error !== null && 'type' in error
      && (error as { type?: string }).type === 'entity.too.large';
    if (tooLarge) {
      res.status(413).json({ error: 'That payload is over 8 MB. Split the log and import the part you need.' });
      return;
    }
    console.error(error);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
