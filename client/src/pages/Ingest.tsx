import { useState } from 'react';
import { api } from '../api';
import type { ImportResult } from '../types';

const MAX_BYTES = 8 * 1024 * 1024;

export function Ingest({
  sessionId,
  onImported,
}: {
  sessionId: string | null;
  onImported: (result: ImportResult) => void;
}) {
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('paste.log');
  const [append, setAppend] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function readFile(file: File) {
    if (file.size > MAX_BYTES) {
      setError('That file is over 8 MB. Split it and import the part you need.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result ?? ''));
      setFileName(file.name);
      if (!name) setName(file.name.replace(/\.[^.]+$/, ''));
      setError(null);
    };
    reader.readAsText(file);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const files = [{ name: fileName || 'paste.log', text }];
      const result = append && sessionId
        ? await api<ImportResult>(`/api/sessions/${sessionId}/files`, {
          method: 'POST',
          body: JSON.stringify({ files }),
        })
        : await api<ImportResult>('/api/sessions', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim() || undefined, files }),
        });
      onImported(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  async function loadSample() {
    setBusy(true);
    setError(null);
    try {
      const result = await api<ImportResult>('/api/sample', { method: 'POST' });
      onImported(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the sample.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Bring a log in</h1>
      <p className="lede">
        Paste, or drop a file. JSON lines, an nginx or apache combined access log, or plain
        {' '}<span className="mono">timestamp LEVEL message</span>.
      </p>
      {error && <p className="banner">{error}</p>}
      <div className="split">
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <div className="field" style={{ marginBottom: 10 }}>
            <span>Session name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Imported log"
              disabled={append}
            />
          </div>
          <div
            className={over ? 'drop over' : 'drop'}
            onDragOver={(event) => { event.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              const file = event.dataTransfer.files[0];
              if (file) readFile(file);
            }}
          >
            <textarea
              value={text}
              onChange={(event) => { setText(event.target.value); setFileName('paste.log'); }}
              placeholder="Paste a log here, or drop a file."
              spellCheck={false}
            />
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <label className="ghost" style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid #d3c9bb' }}>
              Choose file
              <input
                type="file"
                accept=".log,.txt,.json,.jsonl"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) readFile(file);
                }}
              />
            </label>
            {sessionId && (
              <label className="field check">
                <input type="checkbox" checked={append} onChange={(event) => setAppend(event.target.checked)} />
                Append to the open session
              </label>
            )}
            <button className="primary" type="submit" disabled={busy || !text.trim()}>Import log</button>
          </div>
        </form>
        <div className="note-card">
          <h2>Sample incident</h2>
          <p>
            A fictional clinic gateway outage on 12 Mar 2026. Three files share request ids, so the
            trace view has something to follow. No patient data.
          </p>
          <button className="primary" type="button" disabled={busy} onClick={() => void loadSample()}>
            Load sample incident
          </button>
        </div>
      </div>
    </>
  );
}
