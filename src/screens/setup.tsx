
interface Props {
  repo: string;
  token: string;
  error: string;
  busy: boolean;
  onRepo(value: string): void;
  onToken(value: string): void;
  onSubmit(): void;
}

const tokenUrl = 'https://github.com/settings/personal-access-tokens/new?name=Remote%20Markdown%20Reader&description=Read%20and%20edit%20notes&expires_in=one_year&contents=write';

export function SetupScreen(props: Props) {
  return <main class="panel setup-panel">
    <div class="eyebrow">YOUR NOTES, PRIVATE BY DESIGN</div>
    <h1>Connect your notes repo</h1>
    <p class="intro">Read your Markdown notes directly from a private GitHub repository. Your notes stay on GitHub.</p>
    <ol class="setup-steps">
      <li><a href={tokenUrl} target="_blank" rel="noreferrer">Create an access token</a> with the pre-filled one-year expiry and Contents read/write permission.</li>
      <li>On GitHub, restrict the token to only the repository that holds your notes.</li>
      <li>Enter the repository and token below. The token is stored only in this browser and sent only to GitHub.</li>
    </ol>
    <form onSubmit={(event: SubmitEvent) => { event.preventDefault(); props.onSubmit(); }}>
      <label for="repo">Notes repository</label>
      <input id="repo" name="repo" autocomplete="off" autocapitalize="none" spellcheck={false} placeholder="owner/repository" value={props.repo} onInput={(event) => props.onRepo((event.currentTarget as HTMLInputElement).value)} required />
      <label for="token">Access token</label>
      <input id="token" name="token" type="password" autocomplete="off" autocapitalize="none" spellcheck={false} placeholder="github_pat_…" value={props.token} onInput={(event) => props.onToken((event.currentTarget as HTMLInputElement).value)} required />
      {props.error && <p role="alert" class="error">{props.error}</p>}
      <button type="submit" disabled={props.busy}>{props.busy ? 'Connecting…' : 'Connect repository'}</button>
    </form>
    <p class="small-note">For fewer permissions, grant Contents read/write on this repository only. The app reads notes but does not save changes yet.</p>
    <p class="home-hint">Tip: use your browser’s Add to Home Screen option for quick access.</p>
  </main>;
}
