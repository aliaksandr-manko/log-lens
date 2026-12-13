import { useEffect, useState } from 'react';
import { api, queryString, utcInputToIso } from '../api';
import { Bars } from '../components/Bars';
import { Badge } from '../components/Badge';
import { fmtTime } from '../format';
import type { Overview as OverviewData } from '../types';

interface Draft {
  level: string;
  service: string;
  from: string;
  to: string;
}

const EMPTY: Draft = { level: '', service: '', from: '', to: '' };

export function Overview({
  sessionId,
  onOpenGroup,
  onOpenStatus,
}: {
  sessionId: string | null;
  onOpenGroup: (fingerprint: string) => void;
  onOpenStatus: (code: number) => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [applied, setApplied] = useState<Draft>(EMPTY);
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) {
      setData(null);
      return;
    }
    let cancelled = false;
    setError(null);
    api<OverviewData>(`/api/sessions/${sessionId}/overview${queryString({
      level: applied.level || undefined,
      service: applied.service || undefined,
      from: utcInputToIso(applied.from),
      to: utcInputToIso(applied.to),
    })}`)
      .then((body) => { if (!cancelled) setData(body); })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the overview.');
      });
    return () => { cancelled = true; };
  }, [sessionId, applied]);

  if (!sessionId) {
    return (
      <>
        <h1>Overview</h1>
        <p className="lede">Load a log to see the error groups and the timeline.</p>
      </>
    );
  }

  const errors = (data?.byLevel.error ?? 0) + (data?.byLevel.fatal ?? 0);
  const maxCount = data?.groups[0]?.count ?? 1;
  const filtering = Boolean(applied.level || applied.service || applied.from || applied.to);

  return (
    <>
      <h1>Overview</h1>
      <p className="lede">
        Ids and numbers are stripped, so the same failure with a different device id stays in one group.
        Times are UTC.
      </p>
      {error && <p className="banner">{error}</p>}
      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(draft);
        }}
      >
        <label>
          Level
          <select value={draft.level} onChange={(event) => setDraft({ ...draft, level: event.target.value })}>
            <option value="">All levels</option>
            {(data?.levels ?? ['error', 'warn', 'info']).map((level) => (
              <option key={level} value={level}>{level}</option>
            ))}
          </select>
        </label>
        <label>
          Service
          <select value={draft.service} onChange={(event) => setDraft({ ...draft, service: event.target.value })}>
            <option value="">All services</option>
            {(data?.services ?? []).map((service) => (
              <option key={service} value={service}>{service}</option>
            ))}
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
        {filtering && (
          <button className="ghost" type="button" onClick={() => { setDraft(EMPTY); setApplied(EMPTY); }}>
            Clear
          </button>
        )}
      </form>

      {data && (
        <>
          <div className="stats">
            <div className="stat"><span>Lines</span><b>{data.total}</b></div>
            <div className="stat bad"><span>Errors</span><b>{errors}</b></div>
            <div className="stat warn"><span>Warnings</span><b>{data.byLevel.warn ?? 0}</b></div>
            <div className="stat"><span>First (UTC)</span><b>{fmtTime(data.firstTs)}</b></div>
            <div className="stat"><span>Last (UTC)</span><b>{fmtTime(data.lastTs)}</b></div>
          </div>
          {data.unparsed > 0 && (
            <p className="muted">{data.unparsed} lines did not match a known format and were kept as raw.</p>
          )}

          <section className="card">
            <h2>Lines over time</h2>
            <Bars buckets={data.buckets} sizeMs={data.bucketMs} />
          </section>

          {data.statuses.length > 0 && (
            <section className="card">
              <h2>HTTP statuses</h2>
              <div className="chips">
                {data.statuses.map((status) => (
                  <button
                    key={status.code}
                    type="button"
                    className={status.code >= 500 ? 'chip bad' : status.code >= 400 ? 'chip warn' : 'chip'}
                    onClick={() => onOpenStatus(status.code)}
                  >
                    {status.code} <b>× {status.count}</b>
                  </button>
                ))}
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>
                Counts are lines. A proxy line and an app line for the same call both count.
              </p>
            </section>
          )}

          <section className="card">
            <h2>
              Top groups
              <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>
                {applied.level ? applied.level : 'errors, fatals, and warnings'}
              </span>
            </h2>
            {data.groups.length === 0 ? (
              <p className="muted">Nothing in this filter.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Count</th>
                      <th>Group</th>
                      <th>Seen</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.groups.map((group) => (
                      <tr key={`${group.level}:${group.fingerprint}`}>
                        <td className="count">
                          <b>{group.count}</b>
                          <span className="meter" style={{ width: `${Math.max(8, (group.count / maxCount) * 72)}px` }} />
                        </td>
                        <td>
                          <div className="fp">{group.fingerprint}</div>
                          <div className="example">{group.example}</div>
                        </td>
                        <td>
                          <Badge level={group.level} />
                          <div className="example">{fmtTime(group.firstTs)} → {fmtTime(group.lastTs)}</div>
                        </td>
                        <td>
                          <button className="ghost" type="button" onClick={() => onOpenGroup(group.fingerprint)}>
                            Show lines
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
