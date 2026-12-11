import './styles/tokens.css';
import './styles/components/pda.css';
import shell from './pda-shell.html?raw';
import { show } from './pda-ui.js';
import { initGym } from './pda-gym';
import { initManga } from './pda-manga';

export function openPda(startScreen) {
  document.getElementById('root').innerHTML = shell;
  initGym();
  const enterManga = initManga();

  // Mobile Safari can leave the layout viewport at full height when the keyboard opens.
  const viewport = window.visualViewport;
  if (viewport) {
    const fitDialogs = () => {
      const style = document.documentElement.style;
      if (viewport.scale !== 1) {
        style.removeProperty('--pda-visible-height');
        style.removeProperty('--pda-keyboard-offset');
        return;
      }
      style.setProperty('--pda-visible-height', `${viewport.height}px`);
      style.setProperty('--pda-keyboard-offset', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    fitDialogs();
    viewport.addEventListener('resize', fitDialogs);
    viewport.addEventListener('scroll', fitDialogs);
  }

  function navigate(screen) {
    show(screen);
    if (screen === 'manga') enterManga();
  }

  for (const button of document.querySelectorAll('[data-screen]')) {
    button.addEventListener('click', () => navigate(button.dataset.screen));
  }
  navigate(startScreen);

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/strength-worker.js').catch(() => undefined);
  }
}
