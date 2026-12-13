import { useEffect, useState } from 'react';
import { api, queryString, utcInputToIso } from '../api';
import { Badge } from '../components/Badge';
import { fmtTime } from '../format';
import type { Entry, EntryPage } from '../types';

const PAGE = 40;

interface Draft {
  level: string;
  service: string;
  from: string;
  to: string;
  q: string;
}

const EMPTY: Draft = { level: '', service: '', from: '', to: '', q: '' };

export function Lines({
  sessionId,
  fingerprint,
  onClearFingerprint,
  onTrace,
  onStatus,
}: {
  sessionId: string | null;
  fingerprint: string | null;
  onClearFingerprint: () => void;
  onTrace: (requestId: string) => void;
  onStatus: (code: number) => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [applied, setApplied] = useState<Draft>(EMPTY);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<EntryPage | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setOffset(0); }, [fingerprint, applied]);

  useEffect(() => {
    if (!sessionId) {
      setPage(null);
      return;
    }
    let cancelled = false;
    setError(null);
    api<EntryPage>(`/api/sessions/${sessionId}/entries${queryString({
      level: applied.level || undefined,
      service: applied.service || undefined,
      from: utcInputToIso(applied.from),
      to: utcInputToIso(applied.to),
      q: applied.q || undefined,
      fingerprint: fingerprint || undefined,
      limit: String(PAGE),
      offset: String(offset),
    })}`)
      .then((body) => { if (!cancelled) setPage(body); })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load lines.');
      });
    return () => { cancelled = true; };
  }, [sessionId, applied, fingerprint, offset]);

  if (!sessionId) {
    return (
      <>
        <h1>Log lines</h1>
        <p className="lede">Open a session to read the parsed lines.</p>
      </>
    );
  }

  const total = page?.total ?? 0;

  return (
    <>
      <h1>Log lines</h1>
      <p className="lede">Time order. Click a row for the raw line. Request ids and statuses open the other views.</p>
      {error && <p className="banner">{error}</p>}
      {fingerprint && (
        <div className="group-banner">
          <span className="fp">{fingerprint}</span>
          <button className="ghost" type="button" onClick={onClearFingerprint}>Clear group</button>
        </div>
      )}
      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(draft);
        }}
      >
        <label>
          Search
          <input
            value={draft.q}
            onChange={(event) => setDraft({ ...draft, q: event.target.value })}
            className="search"
            placeholder="message or id"
          />
        </label>
        <label>
          Level
          <select value={draft.level} onChange={(event) => setDraft({ ...draft, level: event.target.value })}>
            <option value="">All levels</option>
            {(page?.levels ?? []).map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <label>
          Service
          <select value={draft.service} onChange={(event) => setDraft({ ...draft, service: event.target.value })}>
            <option value="">All services</option>
            {(page?.services ?? []).map((service) => <option key={service} value={service}>{service}</option>)}
          </select>
        </label>
        <label>
          From (UTC)
          <input type="datetime-local" step={60} value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
        </label>
        <label>
          To (UTC)
          <input type="datetime-local" step={60} value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
        </label>
        <button className="primary" type="submit">Apply</button>
      </form>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time (UTC)</th>
              <th>Level</th>
              <th>Service</th>
              <th>Status</th>
              <th>Request</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>
            {page?.entries.map((entry) => (
              <LineRow
                key={entry.id}
                entry={entry}
                open={openId === entry.id}
                onToggle={() => setOpenId(openId === entry.id ? null : entry.id)}
                onTrace={onTrace}
                onStatus={onStatus}
              />
            ))}
            {page && page.entries.length === 0 && (
              <tr><td colSpan={6} className="muted">Nothing in this filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button className="ghost" type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
          Previous
        </button>
        <span>{total === 0 ? '0' : `${offset + 1}–${Math.min(offset + (page?.entries.length ?? 0), total)}`} of {total}</span>
        <button className="ghost" type="button" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
          Next
        </button>
      </div>
    </>
  );
}

function LineRow({
  entry,
  open,
  onToggle,
  onTrace,
  onStatus,
}: {
  entry: Entry;
  open: boolean;
  onToggle: () => void;
  onTrace: (requestId: string) => void;
  onStatus: (code: number) => void;
}) {
  return (
    <>
      <tr onClick={(event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        onToggle();
      }}>
        <td className="mono">{fmtTime(entry.ts)}</td>
        <td><Badge level={entry.level} /></td>
        <td>{entry.service ?? '—'}</td>
        <td>
          {entry.statusCode ? (
            <button className="link" type="button" onClick={() => onStatus(entry.statusCode as number)}>{entry.statusCode}</button>
          ) : '—'}
        </td>
        <td>
          {entry.requestId ? (
            <button className="link" type="button" onClick={() => onTrace(entry.requestId as string)}>{entry.requestId}</button>
          ) : '—'}
        </td>
        <td className="msg">{entry.message}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6}>
            <div className="muted" style={{ marginBottom: 6 }}>
              {entry.source ?? 'unknown file'}
              {entry.durationMs !== null ? ` · ${entry.durationMs} ms` : ''}
              {entry.method ? ` · ${entry.method} ${entry.path ?? ''}` : ''}
            </div>
            <pre className="raw">{entry.raw}</pre>
          </td>
        </tr>
      )}
    </>
  );
}
