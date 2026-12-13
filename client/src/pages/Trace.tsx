import { useEffect, useState } from 'react';
import { api } from '../api';
import { Badge } from '../components/Badge';
import { fmtTime } from '../format';
import type { Entry } from '../types';

export function Trace({
  sessionId,
  requestId,
  onRequestId,
}: {
  sessionId: string | null;
  requestId: string;
  onRequestId: (id: string) => void;
}) {
  const [draft, setDraft] = useState(requestId);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState('');

  useEffect(() => { setDraft(requestId); }, [requestId]);

  useEffect(() => {
    if (!sessionId || !requestId.trim()) {
      setEntries(null);
      return;
    }
    let cancelled = false;
    setError(null);
    api<{ entries: Entry[] }>(`/api/sessions/${sessionId}/trace?requestId=${encodeURIComponent(requestId.trim())}`)
      .then((body) => {
        if (cancelled) return;
        setEntries(body.entries);
        setSearched(requestId.trim());
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Trace failed.');
      });
    return () => { cancelled = true; };
  }, [sessionId, requestId]);

  if (!sessionId) {
    return (
      <>
        <h1>Request trace</h1>
        <p className="lede">Open a session, then search for a request id.</p>
      </>
    );
  }

  const services = [...new Set((entries ?? []).map((entry) => entry.service).filter(Boolean))];

  return (
    <>
      <h1>Request trace</h1>
      <p className="lede">Lines that share a request id, in time order, across the files in this session.</p>
      {error && <p className="banner">{error}</p>}
      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          onRequestId(draft.trim());
        }}
      >
        <label>
          Request id
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="req-7c2e" />
        </label>
        <button className="primary" type="submit">Trace</button>
      </form>
      {entries && entries.length === 0 && (
        <p className="muted">No lines with {searched}. It has to match the parsed id, for example req-7c2e.</p>
      )}
      {entries && entries.length > 0 && (
        <>
          <p className="muted">
            {entries.length} lines · {services.join(', ') || 'no service'} · {fmtTime(entries[0].ts)} → {fmtTime(entries[entries.length - 1].ts)} UTC
          </p>
          <ol className="timeline">
            {entries.map((entry) => (
              <li key={entry.id}>
                <time>{fmtTime(entry.ts)}</time>
                <div>
                  <div className="row">
                    <Badge level={entry.level} />
                    <strong>{entry.service ?? 'unknown service'}</strong>
                    {entry.statusCode ? <span className="mono">{entry.statusCode}</span> : null}
                    <span className="muted">{entry.source}</span>
                  </div>
                  <div style={{ marginTop: 4 }}>{entry.message}</div>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}
