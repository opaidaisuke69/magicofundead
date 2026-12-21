import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { Assets } from './assets/AssetLoader';
import './styles.css';

// Start downloading models while the player is still in the menus.
Assets.load().catch((err) => console.error('Asset preload failed', err));

createRoot(document.getElementById('root')).render(<App />);

// Offline support for the installed app. Production builds only: in dev it would cache over Vite's hot reload.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err) => console.warn('Service worker failed', err));
  });
}
