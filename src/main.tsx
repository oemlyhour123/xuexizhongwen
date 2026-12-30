import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { getLegalDocumentKind } from './content/legal.ts';
import { initMobileAudioLifecycle } from './lib/audio.ts';
import LegalPage from './pages/LegalPage.tsx';
import './index.css';

initMobileAudioLifecycle();

// Public legal documents (/privacy, /terms) are statically generated for
// crawlers and served by Vercel, but an older PWA service worker may still
// hand back the SPA shell for these paths. Render the same legal content in
// that fallback case instead of booting the studio workspace.
const legalKind = getLegalDocumentKind(window.location.pathname);
if (legalKind && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
  document.documentElement.classList.add('dark');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{legalKind ? <LegalPage kind={legalKind} /> : <App />}</StrictMode>
);
