# Remote Markdown

A small phone-friendly reader and basic editor for Markdown notes in a private GitHub repository. Notes are fetched directly from GitHub; unsaved drafts are stored in this browser until saved or discarded.

## Setup

Install Node.js 22 and npm, then run `npm ci`. To use the app, create a fine-grained personal access token with **Contents: read and write**, a one-year expiry, and access limited to your notes repository. Open a note and choose **Edit** to change its Markdown. Saving makes a commit on the repository's default branch. Unsaved drafts are saved in browser local storage as you type, and are removed after a successful save or when discarded. Local storage is used because it can persist each edit synchronously without caching repository responses. Start with `npm run dev`, open the local address, and enter the repository as `owner/name` and your token. The token is stored in this browser and sent only to `api.github.com`.

## Commands

- `npm run dev` — start the local development server.
- `npm run typecheck` — check TypeScript.
- `npm run build` — create the production app in `dist/`.
- `npm test` — build the production app and run the whole-app WebKit tests against it.
