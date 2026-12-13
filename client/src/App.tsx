import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { Escalation } from './pages/Escalation';
import { Ingest } from './pages/Ingest';
import { Lines } from './pages/Lines';
import { Overview } from './pages/Overview';
import { Sql } from './pages/Sql';
import { StatusPage } from './pages/Status';
import { Trace } from './pages/Trace';
import type { ImportResult, Session, Tab } from './types';

const TABS: { id: Tab; label: string }[] = [
  { id: 'ingest', label: 'Ingest' },
  { id: 'overview', label: 'Overview' },
  { id: 'lines', label: 'Log lines' },
  { id: 'status', label: 'Status codes' },
  { id: 'trace', label: 'Request trace' },
  { id: 'sql', label: 'SQL' },
  { id: 'escalation', label: 'Escalation' },
];

export function App() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('ingest');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [traceId, setTraceId] = useState('');
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const remember = useCallback((id: string | null) => {
    setSessionId(id);
    if (id) sessionStorage.setItem('loglens.session', id);
    else sessionStorage.removeItem('loglens.session');
  }, []);

  const refresh = useCallback(async (selectId?: string) => {
    const body = await api<{ sessions: Session[] }>('/api/sessions');
    setSessions(body.sessions);
    if (selectId) {
      remember(selectId);
      return body.sessions;
    }
    setSessionId((current) => {
      if (current && body.sessions.some((session) => session.id === current)) return current;
      const stored = sessionStorage.getItem('loglens.session');
      const pick = body.sessions.find((session) => session.id === stored) ?? body.sessions[0];
      if (pick) sessionStorage.setItem('loglens.session', pick.id);
      return pick?.id ?? null;
    });
    return body.sessions;
  }, [remember]);

  useEffect(() => {
    let cancelled = false;
    refresh()
      .then((list) => {
        if (cancelled) return;
        if (list.length > 0) setTab('overview');
        setReady(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not load sessions.');
        setReady(true);
      });
    return () => { cancelled = true; };
  }, [refresh]);

  useEffect(() => {
    const label = TABS.find((item) => item.id === tab)?.label ?? 'Log Lens';
    document.title = `${label} · Log Lens`;
  }, [tab]);

  function onImported(result: ImportResult) {
    remember(result.session.id);
    setSessions((current) => {
      const rest = current.filter((session) => session.id !== result.session.id);
      return [result.session, ...rest];
    });
    setFingerprint(null);
    setTab('overview');
    void refresh(result.session.id);
  }

  async function removeSession() {
    if (!sessionId) return;
    const current = sessions.find((session) => session.id === sessionId);
    if (!current) return;
    if (!window.confirm(`Delete "${current.name}"? Parsed lines are removed with it.`)) return;
    await api(`/api/sessions/${sessionId}`, { method: 'DELETE' });
    setFingerprint(null);
    const body = await api<{ sessions: Session[] }>('/api/sessions');
    setSessions(body.sessions);
    remember(body.sessions[0]?.id ?? null);
    if (body.sessions.length === 0) setTab('ingest');
  }

  const selectStatus = useCallback((code: number) => setStatusCode(code), []);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="14" cy="14" r="8" fill="none" stroke="#9ad7cb" strokeWidth="2.4" />
            <circle cx="14" cy="14" r="2.6" fill="#9ad7cb" />
            <path d="M20 20 L26.5 27" stroke="#9ad7cb" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <div>
            <strong>log lens</strong>
            <span>support desk</span>
          </div>
        </div>
        <nav className="nav">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <p className="rail-note">Parsed logs stay in the local SQLite file.</p>
      </aside>
      <div className="main">
        <header className="top">
          <label>
            Session
            <select
              value={sessionId ?? ''}
              onChange={(event) => {
                remember(event.target.value || null);
                setFingerprint(null);
              }}
            >
              <option value="">No session</option>
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.name} ({session.entryCount})
                </option>
              ))}
            </select>
          </label>
          {sessionId && (
            <button className="danger" type="button" onClick={() => void removeSession()}>Delete</button>
          )}
        </header>
        <div className="page">
          {loadError && <p className="banner">{loadError}</p>}
          {!ready ? <p className="muted">Loading…</p> : null}
          {ready && tab === 'ingest' && <Ingest sessionId={sessionId} onImported={onImported} />}
          {ready && tab === 'overview' && (
            <Overview
              sessionId={sessionId}
              onOpenGroup={(value) => { setFingerprint(value); setTab('lines'); }}
              onOpenStatus={(code) => { setStatusCode(code); setTab('status'); }}
            />
          )}
          {ready && tab === 'lines' && (
            <Lines
              sessionId={sessionId}
              fingerprint={fingerprint}
              onClearFingerprint={() => setFingerprint(null)}
              onTrace={(id) => { setTraceId(id); setTab('trace'); }}
              onStatus={(code) => { setStatusCode(code); setTab('status'); }}
            />
          )}
          {ready && tab === 'status' && (
            <StatusPage sessionId={sessionId} selectedCode={statusCode} onSelect={selectStatus} />
          )}
          {ready && tab === 'trace' && (
            <Trace sessionId={sessionId} requestId={traceId} onRequestId={setTraceId} />
          )}
          {ready && tab === 'sql' && <Sql sessionId={sessionId} />}
          {ready && tab === 'escalation' && <Escalation sessionId={sessionId} />}
        </div>
      </div>
    </div>
  );
}
