import { useEffect, useState } from 'react';
import { Card } from './parts.tsx';

const API = '/api/settings/training-plan';

/** BODY: one free-text training plan, edited inline and stored server-side in app_settings. Shown as plain text
 *  with its line breaks kept; nothing is parsed. */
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

  return (
    <Card title="Training plan">
      <div className="plan">
        {draft !== null ? (
          <>
            <textarea className="parts-input plan__input" aria-label="Training plan" value={draft} onChange={(e) => setDraft(e.target.value)} />
            <div className="plan__buttons">
              <button className="parts-button" disabled={busy} onClick={save}>Save</button>
              <button className="parts-button" disabled={busy} onClick={() => { setDraft(null); setMsg(''); }}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            {text === null ? <div className="plan__empty">Loading…</div>
              : text.trim() === '' ? <div className="plan__empty">No plan yet. Paste your training schedule here to keep it next to your runs and strength.</div>
              : <p className="plan__text">{text}</p>}
            <div className="plan__buttons">
              <button className="parts-button" disabled={text === null} onClick={() => setDraft(text ?? '')}>{text?.trim() ? 'Edit' : 'Add plan'}</button>
            </div>
          </>
        )}
        {msg && <div className="plan__msg">{msg}</div>}
      </div>
    </Card>
  );
}
