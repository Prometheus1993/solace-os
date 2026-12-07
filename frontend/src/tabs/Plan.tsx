import { useEffect, useState } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Card } from './parts.tsx';
import { isSafeLink } from './plan-links.ts';

const API = '/api/settings/training-plan';

// Raw HTML stays off (no rehype-raw). Wide tables scroll in their own wrapper; links are clickable only for http(s).
const MD_COMPONENTS: Components = {
  table: ({ node: _node, ...props }) => <div className="plan__table-wrap"><table {...props} /></div>,
  a: ({ node: _node, href, children, ...props }) =>
    isSafeLink(href) ? <a {...props} href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
};

/** BODY: one free-text training plan, edited inline and stored server-side in app_settings. Read mode renders it as
 *  markdown (GFM: tables, task lists); the note itself is stored as typed. */
export function Plan({ onSaved }: { onSaved: () => void | Promise<void> }) {
  const [text, setText] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(API).then((r) => r.json()).then((d: { text: string }) => setText(d.text), () => setMsg('⚠ server offline'));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch(API, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: draft }) });
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok || data.text === undefined) {
        setMsg(`⚠ ${data.error ?? 'could not save'}`);
        return;
      }
      setText(data.text);
      setDraft(null);
      setMsg('');
      await onSaved();
    } catch {
      setMsg('⚠ server offline');
    } finally {
      setBusy(false);
    }
  };

  const editing = draft !== null;
  const empty = text !== null && text.trim() === '';
  return (
    <Card
      className="plan-card"
      title="Training plan"
      headerRight={!editing && <button className="parts-button" disabled={text === null} onClick={() => setDraft(text ?? '')}>{empty ? 'Add plan' : 'Edit'}</button>}
    >
      {editing ? (
        <div className="plan plan--edit">
          <textarea className="parts-input plan__input" aria-label="Training plan" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="plan__buttons">
            <button className="parts-button" disabled={busy} onClick={save}>Save</button>
            <button className="parts-button" disabled={busy} onClick={() => { setDraft(null); setMsg(''); }}>Cancel</button>
          </div>
          {msg && <div className="plan__msg">{msg}</div>}
        </div>
      ) : (
        <div className="plan plan--read">
          {text === null ? <div className="plan__empty">Loading…</div>
            : empty ? <div className="plan__empty">No plan yet. Paste your training schedule here to keep it next to your runs and strength.</div>
            : <div className="plan__md"><Markdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{text}</Markdown></div>}
          {msg && <div className="plan__msg">{msg}</div>}
        </div>
      )}
    </Card>
  );
}
