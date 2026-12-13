import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';

interface SessionBody {
  session: { id: string; name: string; entryCount: number; unparsed: number; sources: string[] };
  files: { name: string; format: string; lines: number; unparsed: number }[];
}

describe('api', { concurrency: false }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'loglens-'));
  const db = openDatabase(path.join(dir, 'test.sqlite'));
  const app = createApp(db);
  let server: Server;
  let base = '';
  let sessionId = '';

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    base = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    rmSync(dir, { recursive: true, force: true });
  });

  async function send(method: string, urlPath: string, body?: unknown) {
    const response = await fetch(`${base}${urlPath}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) as Record<string, unknown> : {} };
  }

  test('health and a status write-up', async () => {
    const health = await send('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal((health.json as { ok: boolean }).ok, true);

    const status = await send('GET', '/api/statuses/502');
    assert.equal(status.status, 200);
    const body = status.json as { title: string; steps: string[] };
    assert.equal(body.title, 'Bad gateway');
    assert.ok(body.steps.length >= 2);

    const missing = await send('GET', '/api/statuses/499');
    assert.equal(missing.status, 200);
    assert.match(String((missing.json as { title: string }).title), /short list/i);
  });

  test('sample incident groups the 502s and traces req-7c2e across files', async () => {
    const created = await send('POST', '/api/sample');
    assert.equal(created.status, 201);
    const body = created.json as unknown as SessionBody;
    sessionId = body.session.id;
    assert.equal(body.session.unparsed, 2);
    assert.ok(body.session.entryCount > 200);
    assert.deepEqual(body.session.sources, ['device-gateway.jsonl', 'edge-access.log', 'reading-api.log']);
    const formats = Object.fromEntries(body.files.map((file) => [file.name, file.format]));
    assert.equal(formats['edge-access.log'], 'access');
    assert.equal(formats['device-gateway.jsonl'], 'jsonl');
    assert.equal(formats['reading-api.log'], 'plain');

    const overview = await send('GET', `/api/sessions/${sessionId}/overview`);
    assert.equal(overview.status, 200);
    const groups = (overview.json as { groups: { fingerprint: string; count: number }[] }).groups;
    const upstream = groups.find((group) => group.fingerprint.includes('<http:502>') && group.fingerprint.includes('dev-<n>'));
    assert.ok(upstream);
    assert.ok(upstream.count > 10);
    const edge = groups.find((group) => group.fingerprint === 'POST /api/v1/readings -> 502');
    assert.ok(edge);
    assert.ok(edge.count > 10);

    const buckets = (overview.json as { buckets: { error: number }[]; bucketMs: number }).buckets;
    assert.equal((overview.json as { bucketMs: number }).bucketMs, 60_000);
    assert.ok(buckets.some((bucket) => bucket.error > 5));
    assert.ok(buckets.some((bucket) => bucket.error === 0));

    const trace = await send('GET', `/api/sessions/${sessionId}/trace?requestId=req-7c2e`);
    assert.equal(trace.status, 200);
    const traced = trace.json as { entries: { service: string; level: string }[]; services: string[] };
    assert.equal(traced.entries.length, 5);
    assert.ok(traced.services.includes('edge'));
    assert.ok(traced.services.includes('device-gateway'));
    assert.ok(traced.services.includes('reading-api'));

    const errors = await send('GET', `/api/sessions/${sessionId}/entries?level=error&limit=5`);
    const errorBody = errors.json as { entries: { level: string }[]; total: number };
    assert.ok(errorBody.total > 20);
    assert.ok(errorBody.entries.every((entry) => entry.level === 'error'));
  });

  test('sql console is read-only and saved queries run', async () => {
    const saved = await send('GET', '/api/queries');
    const queries = (saved.json as { queries: { id: string; sql: string }[] }).queries;
    const top = queries.find((query) => query.id === 'top-errors');
    assert.ok(top);

    const ok = await send('POST', '/api/query', { sql: top.sql, sessionId });
    assert.equal(ok.status, 200);
    const result = ok.json as { rows: { hits: number }[]; columns: string[] };
    assert.ok(result.columns.includes('hits'));
    assert.ok(result.rows.length > 0);
    assert.ok(result.rows[0].hits > 1);

    const word = await send('POST', '/api/query', {
      sql: "SELECT COUNT(*) AS n FROM entries WHERE session_id = $session AND message LIKE '%drop%'",
      sessionId,
    });
    assert.equal(word.status, 200);

    const blocked = await send('POST', '/api/query', { sql: 'DELETE FROM entries', sessionId });
    assert.equal(blocked.status, 400);

    const still = await send('GET', '/api/sessions');
    const sessions = (still.json as { sessions: { id: string }[] }).sessions;
    assert.ok(sessions.some((session) => session.id === sessionId));
  });

  test('summary, append, and delete', async () => {
    const summary = await send('GET', `/api/sessions/${sessionId}/summary?case=00021488`);
    assert.equal(summary.status, 200);
    const markdown = String((summary.json as { markdown: string; filename: string }).markdown);
    assert.equal((summary.json as { filename: string }).filename, 'case-00021488.md');
    assert.match(markdown, /req-7c2e/);
    assert.match(markdown, /pool exhaustion/);
    assert.match(markdown, /00021488/);

    const before = await send('GET', `/api/sessions/${sessionId}`);
    const previous = (before.json as { entryCount: number }).entryCount;
    const appended = await send('POST', `/api/sessions/${sessionId}/files`, {
      files: [{
        name: 'extra.log',
        text: '2026-03-12T08:30:00.000Z ERROR [reading-api] request_id=req-extra pool exhausted while storing reading (waited 1000 ms, active 9)\n',
      }],
    });
    assert.equal(appended.status, 200);
    assert.equal((appended.json as { session: { entryCount: number } }).session.entryCount, previous + 1);

    const empty = await send('POST', '/api/sessions', { name: 'empty', files: [{ name: 'blank.log', text: '\n\n' }] });
    assert.equal(empty.status, 400);

    const removed = await send('DELETE', `/api/sessions/${sessionId}`);
    assert.equal(removed.status, 200);
    const gone = await send('GET', `/api/sessions/${sessionId}`);
    assert.equal(gone.status, 404);
  });
});
