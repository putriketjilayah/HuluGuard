import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import 'leaflet/dist/leaflet.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppLocaleProvider } from './i18n/appLocale';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void updateSW(true);
      },
    });
  } else {
    // In development preview, unregister any stale dev PWA Service Workers
    // so live code changes are never shadowed by old cached bundles.
    void navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const reg of registrations) {
        void reg.unregister();
      }
    });
    if ('caches' in window) {
      void window.caches.keys().then((keys) => {
        for (const key of keys) {
          void window.caches.delete(key);
        }
      });
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AppLocaleProvider>
      <App />
    </AppLocaleProvider>
  </ErrorBoundary>
);
