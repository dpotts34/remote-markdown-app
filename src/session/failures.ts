import { GitHubError, retryMessage, type FailureKind } from '../github/api';

export function failureMessage(error: unknown, context: 'setup' | 'read' | 'save' | 'list' = 'read'): string {
  const kind: FailureKind = error instanceof GitHubError ? error.kind : 'other';
  if (kind === 'unauthorized') return context === 'setup'
    ? 'This access token was not accepted. Check it and try again.'
    : 'This access token is no longer valid. Enter a new token to continue.';
  if (kind === 'not-found') return context === 'setup'
    ? 'GitHub could not find this repository, or this token cannot access it. Check the repository and access token, then try again.'
    : 'This content is no longer available on GitHub.';
  if (kind === 'hourly-limit' || kind === 'short-limit') return retryMessage() || 'GitHub is limiting requests. Wait before trying again.';
  if (kind === 'forbidden') return context === 'setup'
    ? 'This token cannot read this repository. Check its repository access and Contents read permission.'
    : 'GitHub refused this request. Check the token’s repository access and permissions.';
  if (kind === 'server') return 'GitHub is having a problem. Try again shortly.';
  if (kind === 'timeout') return context === 'save'
    ? 'GitHub did not answer in time. Your draft is safe; check again before retrying.'
    : 'GitHub did not answer in time. Try again.';
  if (kind === 'offline') return context === 'save'
    ? 'Could not save. Your draft is safe. Check your connection and try again.'
    : 'You’re offline. Reconnect to continue.';
  return context === 'setup'
    ? 'Could not connect to GitHub. Check your connection and try again.'
    : context === 'save'
      ? 'Could not save. Your draft is safe. Check your connection and try again.'
      : 'Could not load this content. Check your connection and try again.';
}
