# Talk to GitHub directly, with no server of our own

The app reads and saves notes through GitHub's REST API straight from the phone. We chose this over a home server reading the vault folder over Tailscale because it works anywhere, needs nothing kept running, and lets other people use the app with only a repository and an access token. It is free, and the limit of 5,000 requests an hour per user is far above one person's reading and editing.

## Consequences

- GitHub's file list has no dates, so sorting by last edit asks GitHub's GraphQL API for them. Everything else uses REST.
- The app shows only what has been pushed to GitHub, so unpushed changes on a computer are invisible to it.
- Every save is a commit.
- The access token lives on the phone.
- The hourly limit is shared with everything else using the same person's GitHub account.
