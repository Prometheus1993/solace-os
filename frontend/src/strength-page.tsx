import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components/parts.css';
import './styles/components/strength.css';
import { StrengthLog } from './tabs/StrengthLog.tsx';

const root = document.getElementById('root');
if (root) createRoot(root).render(
  <StrictMode>
    <main className="str-page">
      <header className="str-page__header">
        <a href="/pda.html">← Solace PDA</a>
        <h1>Strength log</h1>
        <nav aria-label="Strength log sections">
          <a className="parts-button" href="#log-session">Log sets</a>
          <a className="parts-button" href="#logged-sessions">History</a>
        </nav>
      </header>
      <StrengthLog standalone />
    </main>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/strength-worker.js').catch((err: unknown) => {
    console.warn('Offline strength page is unavailable', err);
  });
}
