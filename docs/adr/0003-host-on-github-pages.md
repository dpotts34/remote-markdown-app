# Host the app on GitHub Pages

The app is a set of static files served from GitHub Pages, rather than from a home server over Tailscale. It is free, needs nothing kept running, and lets other people use the same address with their own access token. The page is public, but it holds no notes or tokens: each person's token stays in their own browser and is sent only to GitHub's API.

## Consequences

- Browsers separate saved data by domain, not by path. Any other Pages site on the same `github.io` address could read the stored token, so publish another one only if it or this app has its own domain.
- There is no server to complete a "Sign in with GitHub" flow, so people sign in by pasting an access token.
