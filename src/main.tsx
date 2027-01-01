import { render } from 'preact';
import { keepAppUpdated } from './app-update';
import { AppShell } from './screens/app-shell';
import './style.css';

render(<AppShell />, document.getElementById('app')!);
keepAppUpdated();
