# Cloud browser + AI agent (Browserbase + Stagehand)

The `/browser` page gives every signed-in user their own cloud Chromium
(Browserbase). An AI agent (Stagehand) opens the site named in the task and
either extracts data or performs the action. The user watches live in an
iframe and can take over ("I control"). Cookies and logins are kept between
runs: one Browserbase **Context** per user.

No local Chromium is involved: the browser only runs in Browserbase.

## Pieces

| File | What it does |
|---|---|
| `lib/browserbase.ts` | `getOrCreateContext`, `createSession` (keepAlive, 600 s, context with `persist: true`), `getLiveViewUrl` (live URL of the agent's tab), `releaseSession` |
| `lib/agent.ts` | `prepareBrowserTask` (guardrails + session + DB row), `executeBrowserTask` (Stagehand: goto → extract/act; always ends the session), `runBrowserTask` (both) |
| `lib/config.ts` | `ALLOWED_DOMAINS`, `MAX_CONCURRENT_SESSIONS` (2), `SESSION_TIMEOUT_SEC`, model |
| `lib/cron-tasks.ts` | Tasks Vercel Cron runs |
| `app/api/browser-task` | `POST { task, proxies? }` → `{ taskId, sessionId, liveViewUrl }` at once (the agent continues via `waitUntil`); `GET ?taskId=` → status/result |
| `app/api/cron/browser-task` | Vercel Cron entry, needs `Authorization: Bearer $CRON_SECRET` |
| `app/[locale]/browser` | The page |
| DB | `browser_contexts` (userId → contextId), `browser_tasks` (running → done/failed) |

## Keys and Project ID

1. Sign up at [browserbase.com](https://www.browserbase.com).
2. **Settings** → copy the **API Key** and the **Project ID**.
3. Put them into `.env.local` and into Vercel → Settings → Environment Variables:
   ```
   BROWSERBASE_API_KEY=...
   BROWSERBASE_PROJECT_ID=...
   CRON_SECRET=<any long random string>   # openssl rand -hex 32
   ```
4. The model: Stagehand uses Gemini with the project's `GEMINI_API_KEY`
   (`google/gemini-3.1-flash-lite`). Another model: `STAGEHAND_MODEL`, e.g.
   `google/gemini-3.1-flash` (the key must be for the same provider).
5. Apply the migration: `npx prisma migrate deploy`.

Keys are server-only (no `NEXT_PUBLIC_`), never sent to the browser or logged.

## Contexts

Nothing to do by hand: the first task of a user creates their Browserbase
Context (`bb.contexts.create`) and stores its id in `browser_contexts`. Every
later session opens with that context and `persist: true`, so whatever the user
or the agent logged into stays logged in. The result of every task shows
`contextRememberedFrom`: the time of the previous run read back from a marker
cookie — non-null on the second run means persistence works.

## Guardrails

- **Allowed sites**: a task must name a site, and every site it names must be in
  `ALLOWED_DOMAINS` (subdomains included). The browser additionally gets a
  domain policy with the same list.
- **2 sessions per user** at once (counted from `browser_tasks`).
- **Proxies only on purpose**: a checkbox, off by default (billed per GB).
- Every session is ended in `finally`, whatever happens; it also times out by
  itself after 600 s.

### Add a domain

Edit `ALLOWED_DOMAINS` in `lib/config.ts` (`"example.com"` covers
`www.example.com` too) and deploy.

### Add a cron task

Add an entry to `CRON_TASKS` in `lib/cron-tasks.ts` (user email, task text,
optional zod schema, optional `proxies`). The schedule is in `vercel.json`
(`0 15 * * *` = daily 15:00 UTC; Hobby plan: at most once a day, Pro: up to
every minute). Vercel sends `Authorization: Bearer $CRON_SECRET` itself.

## Cost

Browserbase bills browser time per minute and proxy traffic per MB. Approximate
public prices (check browserbase.com/pricing):

| Plan | Price | Browser hours | Proxy traffic | Concurrent |
|---|---|---|---|---|
| Free | $0 | ~1 h | none | 3 |
| Developer | $20/mo | 100 h, then ~$0.12/h | 1 GB, then ~$12/GB | 25 |
| Startup | $99/mo | 500 h, then ~$0.10/h | 5 GB, then ~$10/GB | 100 |

A typical task takes 1–3 minutes, so 100 hours ≈ 2,000–6,000 tasks. Proxy
traffic is the part that grows fastest: keep the checkbox off unless the site
needs it. The model calls (Gemini Flash-Lite) cost fractions of a cent per step.
