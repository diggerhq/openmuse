# $0 deployment: Cloudflare Workers

Status: **code verified on a clean checkout; not deployed from this machine.**
The blocker is credentials, not configuration: a deployment needs an
OpenComputer account (the agents run there) and a Cloudflare account, and
both have to be created by the owner. Nothing here requires a payment card,
and nothing here requires a paid plan.

## The topology, and why it is the cheap one

- **One Cloudflare Worker** (`wrangler.jsonc` → `npm run deploy`). The free
  Workers plan covers the request volume of a single-owner app.
- **Workers KV** as `OPENMUSE_STORE`: the session map, i.e. which coordinator
  and worker sessions this installation owns. Free on Workers, and durable
  across redeploys, which is what the app needs to survive a restart.
- **A cron trigger** (`* * * * *`) for the fallback return path
  (`src/lib/return-path`). Cron Triggers are free.
- **OpenComputer Serverless Agents**: the coordinator, the topic worker, their
  computers, conversation history and the notes in project memory. These do
  not run in the Worker — the Worker proxies to the platform and keeps the
  API key on the server.

So the Worker holds only the app and the small session index; all
conversation content, agent memory and the computer live on OpenComputer.

### Hosts that are not the $0 answer

- **Render free**: the blueprint needs a persistent disk for the session map,
  and disks require a paid instance; a free instance also spins down. The
  `render.yaml` blueprint is correct, but it is not a free deployment.
- **Fly.io / DigitalOcean / Railway**: same shape as Docker (always-on process
  plus a volume). Useful, but no longer meaningfully free.
- **Docker**: free to run on a machine you already have; it needs a public
  HTTPS origin in front of it, because the coordinator calls back into the app.

## Credentials a deployment needs

Two accounts, both free to create:

| What | Where it comes from | How the app uses it |
| --- | --- | --- |
| `OPENCOMPUTER_API_KEY`, `OPENCOMPUTER_PROJECT_ID` | OpenComputer account; `npx opencomputer login`, then `npm run setup` links or creates the project `openmuse-dev` | server only; runs the agents and stores notes |
| `OPENMUSE_OWNER_SECRET` | `npm run setup` generates it (16+ chars) | what you type into the login form |
| `OPENMUSE_COOKIE_SECRET` | `npm run setup` generates it (32+ chars) | signs the owner cookie |
| `OPENMUSE_AGENT_SECRET` | `npm run setup` generates it (32+ chars) | authenticates the coordinator's calls back to `/api/agent/*` |

A Cloudflare account with `npx wrangler login` is the only other account. No
secret is ever committed: `.env.local` is ignored and mode 600, and
`scripts/deploy-cloudflare.mjs` uploads the file's values as Worker secrets.

## Deployment steps

```sh
npm ci
npx opencomputer login            # browser sign-in; creates/uses the account
npm run setup -- --target cloudflare   # secrets, project link, agent deploy
npx wrangler login                # free Cloudflare account
npm run deploy:cloudflare         # KV namespace, build, deploy, upload secrets
npm run setup -- --origin https://<worker host>   # pin the agents to the URL
```

Then open `https://<worker host>`, sign in with `OPENMUSE_OWNER_SECRET` from
`.env.local`, and ask for a task. The sign-in registers
`OPENMUSE_AGENT_SECRET` with OpenComputer for that origin, which is what lets
delegation work; if delegation fails, check the server's
`installation.register_failed` log line.

`scripts/deploy-cloudflare.mjs` rewrites the placeholder KV id in
`wrangler.jsonc` on first use — commit that line so later deploys reuse the
namespace instead of creating another one.

## What was verified here, and what was not

Verified on this checkout (Node 24 locally; the project targets Node 22):

- `npm ci` — installs from the lockfile, no changes to it.
- `npm run check` — TypeScript (app and agents), Biome, 21 unit tests over 5
  files, and `opencomputer doctor` (0 errors). This **failed before** the fix
  to `scripts/prepare-agent.mjs` described below.
- `npm run build` (Node/server) and `npm run build:cloudflare` (Workers) —
  both succeed; `public/` assets are copied into `dist/client`.
- The production Node build, run with placeholder credentials: `/api/health`
  200 `{ok:true,stateStore:"fs",...}`; `/` 307 → `/login`; `/api/auth/me`
  401 unauthenticated and 200 with the owner cookie; wrong owner secret 401;
  correct secret 200 with a signed `HttpOnly` cookie; `/api/agent/start-topic`
  401 without the bearer secret; a cross-origin
  `POST /api/conversation/replace` 403.
- `/login` in a browser at iPhone 14 Pro size (393×852): no horizontal
  overflow (`scrollWidth === clientWidth`), 16px input text so iOS does not
  zoom on focus, `/manifest.json` served as `application/json`, title
  `Sign in · OpenMuse`.

Not verified here, because it needs live credentials this environment does
not have:

- A real conversation or agent turns (needs `OPENCOMPUTER_*`).
- The Playwright suite (`npm run test:e2e`). It drives real Development
  sessions and refuses to run unless `/api/health` reports installation `e2e`.
- Anything against a deployed Worker: `wrangler` needs `wrangler login`, and
  the Cloudflare and OpenComputer accounts must be the owner's.

## On an iPhone

1. Open the Worker URL in Safari and sign in.
2. Share → **Add to Home Screen**. The app has a manifest
   (`public/manifest.json`), `apple-touch-icon`, `apple-mobile-web-app-*`
   meta tags and `theme-color`, so it launches full-screen without browser
   chrome, under the name OpenMuse.
3. Regenerate the raster icons after editing `public/icon.svg`:
   `node scripts/make-icons.mjs`.

There is no service worker, so the installed app is a standalone window, not
an offline app. Adding one would need a caching strategy for the session API
that this app does not have.

## Model and toolchain limits in this codebase

- The model is declared in agent source, not chosen in the UI:
  `useModel("anthropic/claude-sonnet-4.6")` in
  `opencomputer/agents/coordinator/agent.ts` and the worker. There is no
  provider selector, key form or Gemini/OpenAI setting to configure — the
  model runs on OpenComputer, which holds the provider credentials. Changing
  it means editing that literal (and the `MODEL` constant the instructions
  name), then `npm run deploy:agents` and replacing the coordinator from the
  owner menu.
- "Browser automation" here is the worker's own cloud computer: shell,
  filesystem and network access through the agent's `shell`/`sandbox_exec`
  tools. There is no separate browser service, headless browser pool or paid
  automation subscription in the architecture, and none is added.
