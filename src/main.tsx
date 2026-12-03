import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    // Prevent stale cached SW UI from masking dev changes
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  } else {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      try {
        const lastReload = Number(sessionStorage.getItem('emc_sw_reloaded_at') || '0');
        if (Date.now() - lastReload < 15000) return;
        sessionStorage.setItem('emc_sw_reloaded_at', String(Date.now()));
      } catch {
        // ignore sessionStorage restrictions
      }
      refreshing = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.update())))
        .catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
