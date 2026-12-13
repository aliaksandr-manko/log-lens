export interface SavedQuery {
  id: string;
  name: string;
  sql: string;
}

export const SAVED_QUERIES: SavedQuery[] = [
  {
    id: 'top-errors',
    name: 'Top error groups',
    sql: `SELECT fingerprint, COUNT(*) AS hits, MIN(ts) AS first_seen, MAX(ts) AS last_seen
FROM entries
WHERE session_id = $session AND level IN ('error', 'fatal')
GROUP BY fingerprint
ORDER BY hits DESC
LIMIT 20`,
  },
  {
    id: 'status-mix',
    name: 'HTTP status mix',
    sql: `SELECT status_code, COUNT(*) AS hits
FROM entries
WHERE session_id = $session AND status_code IS NOT NULL
GROUP BY status_code
ORDER BY hits DESC`,
  },
  {
    id: 'by-service',
    name: 'Lines by service and level',
    sql: `SELECT COALESCE(service, '(none)') AS service, level, COUNT(*) AS hits
FROM entries
WHERE session_id = $session
GROUP BY service, level
ORDER BY hits DESC`,
  },
  {
    id: 'window',
    name: 'First and last timestamp',
    sql: `SELECT MIN(ts) AS first_seen, MAX(ts) AS last_seen, COUNT(*) AS lines
FROM entries
WHERE session_id = $session`,
  },
  {
    id: 'one-request',
    name: 'One request id (req-7c2e)',
    sql: `SELECT ts, level, service, status_code, message
FROM entries
WHERE session_id = $session AND request_id = 'req-7c2e'
ORDER BY ts`,
  },
  {
    id: 'server-errors',
    name: '5xx with a request id',
    sql: `SELECT ts, request_id, status_code, service, message
FROM entries
WHERE session_id = $session AND status_code >= 500
ORDER BY ts
LIMIT 50`,
  },
  {
    id: 'slow',
    name: 'Slow lines (over 1s)',
    sql: `SELECT ts, service, duration_ms, status_code, request_id, message
FROM entries
WHERE session_id = $session AND duration_ms >= 1000
ORDER BY duration_ms DESC
LIMIT 50`,
  },
];

export const TABLE_NOTES = `sessions: id, name, created_at, entry_count, unparsed, sources
entries: id, session_id, source, ts, level, service, message, raw, fingerprint, request_id, status_code, method, path, duration_ms

$session is the open session id. One SELECT. Results stop at 200 rows.`;
