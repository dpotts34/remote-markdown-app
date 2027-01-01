# Remote Markdown

A small phone-friendly reader for Markdown notes in a private GitHub repository. Notes are fetched directly from GitHub and are not saved on the device.

## Setup

Install Node.js 22 and npm, then run `npm ci`. To use the app, create a fine-grained personal access token with **Contents: read and write**, a one-year expiry, and access limited to your notes repository. The app currently reads notes; saving is not implemented yet. Start with `npm run dev`, open the local address, and enter the repository as `owner/name` and your token. The token is stored in this browser and sent only to `api.github.com`.

## Commands

- `npm run dev` — start the local development server.
- `npm run typecheck` — check TypeScript.
- `npm run build` — create the production app in `dist/`.
- `npm test` — build the production app and run the whole-app WebKit tests against it.
