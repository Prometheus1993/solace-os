import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { MangaCollection, MangaCollectionCopy } from '@solace/core';
import { formatEur } from './tokens.ts';
import { Field, getJson } from './tabs/parts.tsx';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components/parts.css';
import './styles/components/pda.css';

function MangaCopy({ copy }: { copy: MangaCollectionCopy }) {
  const volume = copy.volumeNumber === null ? (copy.title ?? 'One-shot') : `Vol. ${copy.volumeNumber}`;
  return (
    <li className="pda-copy">
      <div>
        <strong>{volume}</strong>
        {copy.volumeNumber !== null && copy.title && <div>{copy.title}</div>}
        {(copy.shop || copy.acquiredDate) && <small>{[copy.shop, copy.acquiredDate].filter(Boolean).join(' · ')}</small>}
      </div>
      {copy.pricePaid && (
        <span className="pda-copy__price">
          {formatEur(copy.pricePaid.amountCents)}{copy.pricePaid.estimated && <small>Est.</small>}
        </span>
      )}
    </li>
  );
}

function Pda() {
  const [collection, setCollection] = useState<MangaCollection | null>();
  const [query, setQuery] = useState('');
  const refresh = useCallback(async () => setCollection(await getJson<MangaCollection>('/api/manga-collection')), []);
  useEffect(() => {
    void refresh();
    const reconnect = () => void refresh();
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [refresh]);

  const normalized = query.trim().toLocaleLowerCase();
  const matches = collection?.series.filter((s) => [s.title, s.author].some((value) => value?.toLocaleLowerCase().includes(normalized))) ?? [];

  return (
    <main className="pda">
      <header className="pda-header">
        <p className="pda-brand">Solace PDA</p>
        <nav className="pda-nav" aria-label="Solace PDA">
          <a className="parts-button" href="/strength.html">Gym</a>
          <a className="parts-button" href="/pda.html" aria-current="page">Manga</a>
        </nav>
      </header>
      <h1>Manga collection</h1>
      {collection === undefined && <p role="status">Loading your manga…</p>}
      {collection === null && (
        <div className="pda-error">
          <p>Connect Tailscale to load your collection.</p>
          <button type="button" className="parts-button" onClick={() => void refresh()}>Retry</button>
        </div>
      )}
      {collection && (
        <>
          <Field label="Find a series">
            <input type="search" className="parts-input" placeholder="Title or author" value={query} onChange={(event) => setQuery(event.target.value)} />
          </Field>
          {matches.length === 0 && <p role="status">{normalized ? 'No series match your search.' : 'No owned manga in your collection.'}</p>}
          <div className="pda-series">
            {matches.map((series) => (
              <details key={series.id} className="pda-series__item">
                <summary>
                  <span><strong>{series.title}</strong>{series.author && <small>{series.author}</small>}</span>
                  <span className="pda-series__count">{series.copies.length} owned</span>
                </summary>
                <ul>{series.copies.map((copy) => <MangaCopy key={copy.id} copy={copy} />)}</ul>
              </details>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><Pda /></StrictMode>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/strength-worker.js').catch(() => undefined);
}
