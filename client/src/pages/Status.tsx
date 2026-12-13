import { useEffect, useMemo, useState } from 'react';
import { api, queryString } from '../api';
import type { StatusInfo } from '../types';

export function StatusPage({
  sessionId,
  selectedCode,
  onSelect,
}: {
  sessionId: string | null;
  selectedCode: number | null;
  onSelect: (code: number) => void;
}) {
  const [statuses, setStatuses] = useState<StatusInfo[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ statuses: StatusInfo[] }>(`/api/statuses${queryString({ sessionId: sessionId ?? undefined })}`)
      .then((body) => {
        if (cancelled) return;
        setStatuses(body.statuses);
        if (selectedCode === null) {
          const ranked = body.statuses
            .filter((status) => (status.seen ?? 0) > 0 && status.code >= 400)
            .sort((a, b) => (b.seen ?? 0) - (a.seen ?? 0));
          const fallback = body.statuses.find((status) => status.code === 502) ?? body.statuses[0];
          const pick = ranked[0] ?? fallback;
          if (pick) onSelect(pick.code);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load status codes.');
      });
    return () => { cancelled = true; };
  }, [sessionId, selectedCode, onSelect]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return statuses;
    return statuses.filter((status) => (
      String(status.code).includes(needle)
      || status.title.toLowerCase().includes(needle)
      || status.meaning.toLowerCase().includes(needle)
    ));
  }, [statuses, query]);

  const current = statuses.find((status) => status.code === selectedCode) ?? filtered[0];

  return (
    <>
      <h1>HTTP status</h1>
      <p className="lede">
        What the code usually means on an application ticket, and the checks worth doing before you escalate.
      </p>
      {error && <p className="banner">{error}</p>}
      <div className="status-layout">
        <div className="card" style={{ padding: 8 }}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search 502, timeout…"
            style={{ width: '100%', marginBottom: 8 }}
          />
          <ul className="code-list">
            {filtered.map((status) => (
              <li key={status.code}>
                <button
                  type="button"
                  aria-current={current?.code === status.code}
                  onClick={() => onSelect(status.code)}
                >
                  <span>{status.code} {status.title}</span>
                  {(status.seen ?? 0) > 0 && <span className="seen">{status.seen}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
        {current && (
          <article className="card detail">
            <h2>{current.code} {current.title}</h2>
            {(current.seen ?? 0) > 0 && <p className="muted">Seen on {current.seen} lines in this session.</p>}
            <p>{current.meaning}</p>
            <h3>Likely causes</h3>
            <ul>{current.causes.map((cause) => <li key={cause}>{cause}</li>)}</ul>
            <h3>What to check next</h3>
            <ol>{current.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          </article>
        )}
      </div>
    </>
  );
}
