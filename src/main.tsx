import { render } from 'preact';
import { AppShell } from './screens/app-shell';
import './style.css';

render(<AppShell />, document.getElementById('app')!);

if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/remote-markdown-app/service-worker.js', { scope: '/remote-markdown-app/' });
}
