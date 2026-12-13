# Log Lens

Log Lens is a small troubleshooting desk for support engineers. You paste an application log, an nginx or apache access log, or a plain timestamped file (or all three from the same window), and it lines the noise up: the same error stays in one group when only the id changes, you can see when the burst started, and a request id pulls the matching lines from every file. HTTP statuses are written the way you would explain them on a ticket. When engineering wants a write-up instead of a zip of logs, you export a Markdown note and fill in what the customer actually saw.

## Features

- Paste or upload a log. JSON lines, nginx/apache combined access logs, and `timestamp LEVEL [service] message` are detected automatically.
- Normalize lines into one shape: time, level, service, message, status, request id.
- Group similar errors by fingerprint. UUIDs, IPs, request ids, and numbers are stripped so `DEV-10442` and `DEV-22810` land in the same group. HTTP status codes are kept, so a 502 does not merge with a 404.
- Counts over time, top groups, first and last seen, and filters for level, service, and time range.
- HTTP status notes: what the code usually means, likely causes, and what to check before escalating.
- Request trace across every file in the session.
- Parsed logs stored in SQLite, with a read-only SQL console and saved queries.
- Escalation note as Markdown, with a case number if you have one.
- A fictional sample incident in `samples/` so the views are not empty the first time you open the app.

## Screenshots

Overview of the sample incident. The 502 burst sits in the middle of the hour, separate from the 401s and 404s.

![Overview with the error spike and top groups](docs/screenshots/overview.png)

One fingerprint opened as log lines. These are all `POST /api/v1/readings -> 502`.

![Log lines for the 502 group](docs/screenshots/lines.png)

`req-7c2e` across the edge log, the gateway, and the reading API.

![Request trace for req-7c2e](docs/screenshots/trace.png)

The 502 note, with how many times it showed up in the open session.

![HTTP 502 explainer](docs/screenshots/status.png)

Saved query for the top error groups. `$session` is the open session.

![Read-only SQL console](docs/screenshots/sql.png)

Markdown draft for the ticket. The blanks at the bottom are for what the logs cannot know.

![Escalation note](docs/screenshots/escalation.png)

## Tech stack

- React 18, TypeScript, Vite
- Express, TypeScript
- SQLite through Node's built-in `node:sqlite` (Node.js 22 or newer)
- The chart is a small SVG component. There is no UI kit.

## Architecture

The UI talks to `/api`. In development, Vite proxies that to the API. In the Docker image, Express serves the built UI from the same origin.

```
browser
  |
  |  /api
Express
  |-- parser (JSON lines, combined access log, plain text)
  |-- fingerprint
  |-- SQLite: sessions, entries
  |-- status catalog
  |-- Markdown summary
```

An upload is a session. You can append another file to the same session, which is how a request id lines up across an access log and an app log. The sample button loads all three files in `samples/` into one session.

`samples/` is a fictional clinic-gateway outage on 12 Mar 2026. No patient data. `node scripts/make-sample-incident.mjs` rewrites those files.

## How to run locally

Node.js 22 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173. The API listens on port 3001.

`npm run dev` starts both. Node prints an experimental warning for `node:sqlite`. That module is built in, and the warning is expected on Node 22.

One process, with the UI served by the API:

```bash
npm run serve
```

Open http://localhost:3001.

Or:

```bash
docker compose up --build
```

Open http://localhost:3001. The database file lives in a Docker volume.

Imports are capped at 8 MB and 30,000 lines. There is no login. This is a single-user desk tool.

## How to run tests

```bash
npm test
npm run lint
```

`npm test` runs the server suite (parser, fingerprints, the read-only SQL guard, the escalation note, and the HTTP API against the sample logs). `npm run lint` is ESLint plus `tsc` for the server and the client. GitHub Actions runs both on push and pull request.

## Environment variables

Copy `.env.example` to `.env`. Do not commit `.env`.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `PORT` | API | Listen port. Default `3001`. |
| `DATABASE_PATH` | API | SQLite file. Relative paths are from the repo root. Default `data/loglens.sqlite`. |
| `CLIENT_ORIGIN` | API | Browser origins allowed to call the API directly, comma-separated. The Vite proxy does not need this. |
| `VITE_API_URL` | UI build | Public API origin when the UI is hosted apart from the API. No trailing slash. Leave empty for local dev and Docker. |

Vite reads env files from the repo root (`envDir` in `client/vite.config.ts`). `VITE_API_URL` is baked in at build time.

## Deployment

The UI can be deployed to Vercel. The API cannot: it is a long-running Node process with a SQLite file.

1. In the Vercel project, set the root directory to `client` (framework preset Vite). `client/vercel.json` rewrites routes to `index.html`.
2. Set `VITE_API_URL` to the public API origin, with no trailing slash, and redeploy so the value is baked into the build.
3. Run the API somewhere that can hold a disk (a VM, or the Docker image). Set `CLIENT_ORIGIN` to the Vercel URL so the browser is allowed to call it.

`npm run serve` and `docker compose up --build` are the same-origin setup, which does not need `VITE_API_URL`.

## What I'd improve next

- Follow a file that is still being written, instead of a one-shot paste.
- Redact tokens before they land in SQLite. I have seen device tokens in real logs and I do not want them sitting in a tool database.
- A note on each error group, so the next person on the case can see what was already tried.
- More access-log dialects. Combined covers what I get from our edge, not every custom `log_format`.
