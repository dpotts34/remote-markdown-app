import { render } from 'preact';
import { AppShell } from './screens/app-shell';
import './style.css';

render(<AppShell />, document.getElementById('app')!);

if ('serviceWorker' in navigator) {
  const registerServiceWorker = () => navigator.serviceWorker.register('/remote-markdown-app/service-worker.js', { scope: '/remote-markdown-app/' });
  if (document.readyState === 'complete') {
    void registerServiceWorker();
  } else {
    window.addEventListener('load', () => { void registerServiceWorker(); }, { once: true });
  }
}
