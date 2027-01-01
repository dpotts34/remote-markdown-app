interface Props {
  repo: string;
  token: string;
  error: string;
  busy: boolean;
  offline: boolean;
  onRepo(value: string): void;
  onToken(value: string): void;
  onSubmit(): void;
  onRetry(): void;
  tokenOnly?: boolean;
  onCancel?(): void;
}

const tokenUrl = 'https://github.com/settings/personal-access-tokens/new?name=Remote%20Markdown%20Reader&description=Read%20notes&expires_in=365&contents=write';

export function SetupScreen(props: Props) {
  return <main class={props.tokenOnly ? 'panel setup-panel reauth-panel' : 'panel setup-panel'}>
    <h1>{props.tokenOnly ? 'Enter a new access token' : 'Connect your notes repo'}</h1>
    {props.tokenOnly
      ? <p class="intro">GitHub no longer accepts the saved token. <a href={tokenUrl} target="_blank" rel="noreferrer">Create a new one</a>, select only your notes repository, and paste it here. Your place and drafts are kept.</p>
      : <p class="intro">Read Markdown notes in a private GitHub repository. Your notes stay on GitHub.</p>}
    {!props.tokenOnly && <ol class="setup-steps">
      <li><a href={tokenUrl} target="_blank" rel="noreferrer">Create an access token</a> with the pre-filled one-year expiry and Contents read/write permission.</li>
      <li>On GitHub, select only the repository that holds your notes.</li>
      <li>Enter the repository and token. The token stays in this browser and is sent only to GitHub.</li>
    </ol>}
    {props.offline && <p role="status" class="offline-message">You’re offline. Try again when you’re connected.</p>}
    <form onSubmit={(event: SubmitEvent) => { event.preventDefault(); props.onSubmit(); }}>
      {!props.tokenOnly && <>
        <label for="repo">Notes repository</label>
        <input id="repo" name="repo" autocomplete="off" autocapitalize="none" spellcheck={false} placeholder="owner/repository" value={props.repo} onInput={(event) => props.onRepo((event.currentTarget as HTMLInputElement).value)} required />
      </>}
      <label for="token">Access token</label>
      <input id="token" name="token" type="password" autocomplete="off" autocapitalize="none" spellcheck={false} placeholder="github_pat_…" value={props.token} onInput={(event) => props.onToken((event.currentTarget as HTMLInputElement).value)} required />
      {props.error && <p role="alert" class="error">{props.error}</p>}
      <button type="submit" disabled={props.busy}>{props.busy ? 'Connecting…' : 'Connect repository'}</button>
    </form>
    {props.offline && <button type="button" class="retry-button" onClick={props.onRetry}>Try again</button>}
    {props.tokenOnly && props.onCancel && <button type="button" class="secondary-button" onClick={props.onCancel}>Back to notes</button>}
    {!props.tokenOnly && <p class="small-note">Edit and save notes directly to GitHub. Unsaved drafts are kept in this browser until saved or discarded.</p>}
    {!props.tokenOnly && !isHomeScreenApp() && <p class="home-hint">On iPhone, tap Share, then Add to Home Screen. Add the app before signing in; Home Screen apps don’t share Safari’s saved sign-in.</p>}
  </main>;
}

function isHomeScreenApp(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
