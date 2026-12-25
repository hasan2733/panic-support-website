import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { registerServiceWorker } from './pwa/registerServiceWorker.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Offline shell + update prompt (progressive enhancement — never blocks
// the app). A waiting update prompts the user instead of trapping an
// open/installed app on a stale shell; see src/pwa/registerServiceWorker.ts.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void registerServiceWorker();
}
