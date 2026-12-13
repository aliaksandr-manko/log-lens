import assert from 'node:assert/strict';
import test from 'node:test';
import { bucketSizeMs, buildBuckets } from '../src/buckets.js';
import { buildSummary, observations, type SummaryGroup } from '../src/summary.js';

function group(fingerprint: string, count = 4): SummaryGroup {
  return {
    fingerprint,
    level: 'error',
    count,
    firstTs: '2026-03-12T08:14:11.000Z',
    lastTs: '2026-03-12T08:22:00.000Z',
    example: fingerprint,
  };
}

test('a 502 burst with pool and timeout text is one story', () => {
  const notes = observations(
    [
      group('pool exhausted while storing reading (waited <n> ms, active <n>)'),
      group('connection timeout after <n>ms talking to postgres <ip>:<n>'),
    ],
    [{ code: 502, count: 30 }, { code: 401, count: 5 }, { code: 404, count: 4 }, { code: 429, count: 3 }],
  );
  assert.match(notes[0], /pool exhaustion/);
  assert.match(notes[0], /502/);
  assert.ok(notes.some((note) => note.includes('401')));
  assert.ok(notes.some((note) => note.includes('429')));
  assert.ok(notes.some((note) => note.includes('404')));
});

test('summary markdown names the case, the group, and leaves blanks for the ticket', () => {
  const { markdown, filename } = buildSummary({
    sessionName: 'Clinic gateway — 12 Mar 2026',
    caseNumber: '00021488',
    sources: ['edge-access.log'],
    firstTs: '2026-03-12T08:00:02.000Z',
    lastTs: '2026-03-12T08:45:02.000Z',
    byLevel: { error: 10, warn: 2, info: 40 },
    groups: [group('POST /api/v1/readings -> 502', 12)],
    statuses: [{ code: 502, count: 12 }],
    exampleRequest: { requestId: 'req-7c2e', count: 5 },
  });
  assert.equal(filename, 'case-00021488.md');
  assert.match(markdown, /# Escalation: case 00021488/);
  assert.match(markdown, /POST \/api\/v1\/readings -> 502/);
  assert.match(markdown, /req-7c2e/);
  assert.match(markdown, /\*\*Impact:\*\*/);
  assert.match(markdown, /Bad gateway/);
});

test('bucket size follows the span, and empty minutes stay in the series', () => {
  assert.equal(bucketSizeMs(30 * 60 * 1000), 60 * 1000);
  assert.equal(bucketSizeMs(10 * 60 * 60 * 1000), 60 * 60 * 1000);
  assert.equal(bucketSizeMs(10 * 24 * 60 * 60 * 1000), 24 * 60 * 60 * 1000);

  const built = buildBuckets([
    { ts: '2026-03-12T08:00:00.000Z', level: 'info' },
    { ts: '2026-03-12T08:02:30.000Z', level: 'error' },
  ]);
  assert.equal(built.sizeMs, 60_000);
  assert.equal(built.buckets.length, 3);
  assert.equal(built.buckets[1].error, 0);
  assert.equal(built.buckets[2].error, 1);
});
