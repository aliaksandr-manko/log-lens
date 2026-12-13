import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprintAccess, fingerprintMessage } from '../src/fingerprint.js';

test('device ids and durations collapse, status codes stay', () => {
  const a = fingerprintMessage('upstream returned 502 for device DEV-10442 after 5000ms');
  const b = fingerprintMessage('upstream returned 502 for device DEV-22810 after 3000ms');
  const c = fingerprintMessage('upstream returned 404 for device DEV-10442 after 5000ms');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /<http:502>/);
  assert.match(a, /dev-<n>/);
  assert.match(a, /<n>ms/);
  assert.doesNotMatch(a, /10442/);
  assert.doesNotMatch(a, /5000/);
});

test('request ids in the message do not split a group', () => {
  const a = fingerprintMessage('request_id=req-7c2e pool exhausted while storing reading (waited 5000 ms, active 20)');
  const b = fingerprintMessage('request_id=req-a1ff pool exhausted while storing reading (waited 3000 ms, active 21)');
  assert.equal(a, b);
  assert.match(a, /request_id=<id>/);
  assert.doesNotMatch(a, /7c2e/);
});

test('uuids, ips, and long hex tokens collapse', () => {
  const first = fingerprintMessage('failed job 6f1d8c2e-1b2a-4c3d-9e8f-112233445566 talking to 10.4.0.18');
  const second = fingerprintMessage('failed job aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee talking to 10.4.0.22');
  assert.equal(first, second);
  assert.match(first, /<uuid>/);
  assert.match(first, /<ip>/);

  const token = fingerprintMessage('token deadbeefdeadbeef0123456789abcdef rejected');
  assert.match(token, /<hex>/);
  assert.doesNotMatch(token, /deadbeef/);
});

test('access fingerprints keep the status and strip numeric path segments', () => {
  const missing = fingerprintAccess('GET', '/api/v1/devices/99001', 404);
  const other = fingerprintAccess('get', '/api/v1/devices/99014?verbose=1', 404);
  const ok = fingerprintAccess('GET', '/api/v1/devices/99001', 200);
  assert.equal(missing, 'GET /api/v1/devices/<n> -> 404');
  assert.equal(missing, other);
  assert.notEqual(missing, ok);
});
