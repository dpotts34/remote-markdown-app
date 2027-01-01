import { useRepositoryFileList } from '../files/repository-file-list';

export function RefreshControls() {
  const { changed, refreshing, refresh } = useRepositoryFileList();
  return <div class="refresh-controls">
    {changed && !refreshing
      ? <button type="button" class="change-notice" onClick={refresh}>Changes available</button>
      : <button type="button" class="refresh-button" aria-label={refreshing ? 'Refreshing…' : 'Refresh'} onClick={refresh} disabled={refreshing}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4v6h-6" /><path d="M20.5 15a9 9 0 1 1-2.1-9.4L21 10" /></svg>
      </button>}
  </div>;
}

export function RefreshMessages() {
  const { pullPrompt, refreshError } = useRepositoryFileList();
  return <>
    {pullPrompt && <p role="status" class="pull-prompt">{pullPrompt}</p>}
    {refreshError && <p role="status" class="refresh-error">{refreshError}</p>}
  </>;
}
