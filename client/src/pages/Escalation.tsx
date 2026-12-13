import { useEffect, useState } from 'react';
import { api, queryString } from '../api';

export function Escalation({ sessionId }: { sessionId: string | null }) {
  const [caseNumber, setCaseNumber] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [filename, setFilename] = useState('escalation.md');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function load(caseValue: string) {
    if (!sessionId) return;
    setError(null);
    setCopied(false);
    try {
      const body = await api<{ markdown: string; filename: string }>(
        `/api/sessions/${sessionId}/summary${queryString({ case: caseValue.trim() || undefined })}`,
      );
      setMarkdown(body.markdown);
      setFilename(body.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build the note.');
    }
  }

  useEffect(() => {
    setMarkdown('');
    if (sessionId) void load('');
    // Reload when the session changes. The case number is applied with the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  function download() {
    const blob = new Blob([markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
    } catch {
      setError('Clipboard was blocked. Download the file instead.');
    }
  }

  if (!sessionId) {
    return (
      <>
        <h1>Escalation note</h1>
        <p className="lede">Open a session to draft the note.</p>
      </>
    );
  }

  return (
    <>
      <h1>Escalation note</h1>
      <p className="lede">
        A Markdown draft you can paste into the case. Fill in what the customer saw. The logs cannot know that.
      </p>
      {error && <p className="banner">{error}</p>}
      <form
        className="filters"
        onSubmit={(event) => {
          event.preventDefault();
          void load(caseNumber);
        }}
      >
        <label>
          Case number
          <input value={caseNumber} onChange={(event) => setCaseNumber(event.target.value)} placeholder="00021488" />
        </label>
        <button className="primary" type="submit">Build note</button>
        <button className="ghost" type="button" disabled={!markdown} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button className="ghost" type="button" disabled={!markdown} onClick={download}>Download .md</button>
      </form>
      {markdown && <pre className="markdown">{markdown}</pre>}
    </>
  );
}
