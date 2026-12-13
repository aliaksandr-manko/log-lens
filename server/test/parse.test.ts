import assert from 'node:assert/strict';
import test from 'node:test';
import { detectFormat, parseLog } from '../src/parse.js';
import { parseTimestamp } from '../src/time.js';

test('parses nginx combined, a quoted request id, and a key/value tail', () => {
  const text = [
    '10.8.0.14 - - [12/Mar/2026:08:14:11 +0000] "POST /api/v1/readings HTTP/1.1" 502 128 "-" "DeviceAgent/2.4.1" "req-7c2e" 5.012',
    '10.8.0.22 - - [12/Mar/2026:08:15:22 +0000] "POST /api/v1/readings HTTP/1.1" 502 128 "-" "DeviceAgent/2.4.1" req_id=req-91ab rt=4.882',
    '2001:db8::1 - - [12/Mar/2026:08:00:02 +0000] "GET /health HTTP/1.1" 200 18 "-" "kube-probe/1.29"',
  ].join('\n');

  assert.equal(detectFormat(text), 'access');
  const parsed = parseLog(text);
  assert.equal(parsed.unparsed, 0);
  assert.equal(parsed.entries[0].requestId, 'req-7c2e');
  assert.equal(parsed.entries[0].statusCode, 502);
  assert.equal(parsed.entries[0].level, 'error');
  assert.equal(parsed.entries[0].service, 'edge');
  assert.equal(parsed.entries[0].durationMs, 5012);
  assert.equal(parsed.entries[0].ts, '2026-03-12T08:14:11.000Z');
  assert.equal(parsed.entries[0].fingerprint, 'POST /api/v1/readings -> 502');
  assert.equal(parsed.entries[1].requestId, 'req-91ab');
  assert.equal(parsed.entries[1].durationMs, 4882);
  assert.equal(parsed.entries[2].requestId, null);
  assert.equal(parsed.entries[2].level, 'info');
});

test('converts an apache offset to UTC', () => {
  assert.equal(parseTimestamp('12/Mar/2026:01:14:11 -0700'), '2026-03-12T08:14:11.000Z');
});

test('parses JSON lines, including epoch millis', () => {
  const line = JSON.stringify({
    ts: Date.parse('2026-03-12T08:14:11.088Z'),
    severity: 'ERROR',
    service: 'device-gateway',
    request_id: 'req-7c2e',
    durationMs: 5010,
    msg: 'upstream reading-api returned 502 for device DEV-10442',
  });
  const parsed = parseLog(`${line}\n{"timestamp":"2026-03-12T08:16:01.000Z","level":"error","message":`);
  assert.equal(parsed.format, 'jsonl');
  assert.equal(parsed.entries[0].level, 'error');
  assert.equal(parsed.entries[0].service, 'device-gateway');
  assert.equal(parsed.entries[0].requestId, 'req-7c2e');
  assert.equal(parsed.entries[0].ts, '2026-03-12T08:14:11.088Z');
  assert.equal(parsed.entries[0].durationMs, 5010);
  assert.match(parsed.entries[0].fingerprint, /<http:502>/);
  assert.equal(parsed.unparsed, 1);
  assert.equal(parsed.entries[1].level, 'unknown');
});

test('parses plain text with a bracketed service and a comma timestamp', () => {
  const text = [
    '2026-03-12T08:14:11.441Z ERROR [reading-api] request_id=req-7c2e pool exhausted while storing reading (waited 5000 ms, active 20)',
    '2026-03-12 08:19:02,118 ERROR [reading-api] request_id=req-91ab connection timeout after 3000ms talking to postgres 10.4.0.18:5432',
    '2026-03-12T08:21:44.010Z WARN reading-api - retry budget exhausted for request_id=req-7c2e',
  ].join('\n');
  const parsed = parseLog(text);
  assert.equal(parsed.format, 'plain');
  assert.equal(parsed.entries[0].service, 'reading-api');
  assert.equal(parsed.entries[0].requestId, 'req-7c2e');
  assert.equal(parsed.entries[0].level, 'error');
  assert.equal(parsed.entries[1].ts, '2026-03-12T08:19:02.118Z');
  assert.equal(parsed.entries[1].requestId, 'req-91ab');
  assert.match(parsed.entries[1].fingerprint, /<ip>/);
  assert.equal(parsed.entries[2].service, 'reading-api');
  assert.equal(parsed.entries[2].level, 'warn');
  assert.equal(parsed.entries[2].requestId, 'req-7c2e');
  assert.equal(
    parsed.entries[0].fingerprint,
    parseLog('2026-03-12T08:14:12.000Z ERROR [reading-api] request_id=req-other pool exhausted while storing reading (waited 8000 ms, active 21)').entries[0].fingerprint,
  );
});
