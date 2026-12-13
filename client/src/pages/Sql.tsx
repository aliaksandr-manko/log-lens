import { useEffect, useState } from 'react';
import { api } from '../api';
import type { QueryResult, SavedQuery } from '../types';

export function Sql({ sessionId }: { sessionId: string | null }) {
  const [queries, setQueries] = useState<SavedQuery[]>([]);
  const [tables, setTables] = useState('');
  const [queryId, setQueryId] = useState('');
  const [sql, setSql] = useState('');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ queries: SavedQuery[]; tables: string }>('/api/queries').then((body) => {
      setQueries(body.queries);
      setTables(body.tables);
      setQueryId(body.queries[0]?.id ?? '');
      setSql(body.queries[0]?.sql ?? '');
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not load saved queries.');
    });
  }, []);

  async function run(text: string) {
    if (!sessionId) {
      setError('Open a session first. Saved queries use $session.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = await api<QueryResult>('/api/query', {
        method: 'POST',
        body: JSON.stringify({ sql: text, sessionId }),
      });
      setResult(body);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Query failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>SQL</h1>
      <p className="lede">
        Read-only. Useful when the grouped view is not the question you have. <span className="mono">$session</span> is the open session id.
      </p>
      {error && <p className="banner">{error}</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(sql);
        }}
      >
        <div className="filters">
          <label>
            Saved query
            <select
              value={queryId}
              onChange={(event) => {
                const next = queries.find((query) => query.id === event.target.value);
                setQueryId(event.target.value);
                if (next) setSql(next.sql);
              }}
            >
              {queries.map((query) => <option key={query.id} value={query.id}>{query.name}</option>)}
            </select>
          </label>
          <button className="primary" type="submit" disabled={busy}>Run</button>
        </div>
        <textarea className="sql" value={sql} onChange={(event) => setSql(event.target.value)} spellCheck={false} />
      </form>
      <details>
        <summary>Tables</summary>
        <pre className="schema">{tables}</pre>
      </details>
      {result && (
        <section className="card">
          <h2>
            {result.rows.length} rows
            <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>
              {result.elapsedMs < 1 ? '<1 ms' : `${result.elapsedMs} ms`}{result.truncated ? ' · truncated at 200' : ''}
            </span>
          </h2>
          <div className="table-wrap sql-results">
            <table>
              <thead>
                <tr>{result.columns.map((column) => <th key={column}>{column}</th>)}</tr>
              </thead>
              <tbody>
                {result.rows.map((row, index) => (
                  <tr key={index}>
                    {result.columns.map((column) => (
                      <td key={column} className="mono">
                        {row[column] === null || row[column] === undefined
                          ? <span className="muted">null</span>
                          : String(row[column])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
