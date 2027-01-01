import { useRepositoryFileList } from '../files/repository-file-list';

export function RefreshControls() {
  const { changed, refreshing, refresh } = useRepositoryFileList();
  return <div class="refresh-controls">
    {changed && <button type="button" class="change-notice" onClick={refresh}>Changes available</button>}
    <button type="button" class="refresh-button" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
  </div>;
}

export function RefreshMessages() {
  const { pullPrompt, refreshError } = useRepositoryFileList();
  return <>
    {pullPrompt && <p role="status" class="pull-prompt">{pullPrompt}</p>}
    {refreshError && <p role="status" class="refresh-error">{refreshError}</p>}
  </>;
}
