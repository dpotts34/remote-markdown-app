import { routeTo } from '../routes/router';

export function HomeButton() {
  return <button type="button" class="home-button" aria-label="Home" onClick={() => routeTo('folder')}>
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-6h4v6" /></svg>
  </button>;
}
