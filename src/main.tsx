import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { CastListenerView } from './components/CastListenerView.tsx';
import './index.css';

if ('serviceWorker' in navigator && !window.location.pathname.startsWith('/cast/')) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures in restricted preview iframes
    });
  });
}

const castMatch = /^\/cast\/([A-Za-z0-9_-]{8,32})\/?$/.exec(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  castMatch ? <CastListenerView roomId={castMatch[1]} /> : <App />,
);
