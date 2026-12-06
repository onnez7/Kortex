import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { isNativeAppShell } from './lib/apiClient.js';
import './index.css';

// Register PWA Service Worker ONLY on web browsers (never inside Capacitor/Electron native shells)
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNativeAppShell()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
