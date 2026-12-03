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
| `lib/browserbase.ts` | `getOrCreateContext`, `createSession` (keepAlive, 600 s, context with `persist: true`), `createManualSession`, `applyBrowserProfile`, `getLiveViewUrl` (live URL of the agent's tab), `releaseSession` |
| `lib/facebook/proxy.ts` | The account's network: encrypted own proxy, residential pool by city, region, fixed browser profile |
| `lib/agent.ts` | `prepareBrowserTask` (guardrails + session + DB row), `executeBrowserTask` (Stagehand: goto → extract/act; always ends the session), `runBrowserTask` (both) |
| `lib/config.ts` | `ALLOWED_DOMAINS`, `MAX_CONCURRENT_SESSIONS` (2), `SESSION_TIMEOUT_SEC`, model |
| `lib/cron-tasks.ts` | Tasks Vercel Cron runs |
| `app/api/browser-task` | `POST { task, proxies? }` → `{ taskId, sessionId, liveViewUrl }` at once (the agent continues via `waitUntil`); `GET ?taskId=` → status/result |
| `app/api/cron/browser-task` | Vercel Cron entry, needs `Authorization: Bearer $CRON_SECRET` |
| `app/[locale]/browser` | The page |
| DB | `browser_contexts` (userId → contextId), `browser_tasks` (running → done/failed) |

## Keys

1. Sign up at [browserbase.com](https://www.browserbase.com).
2. **Settings** → copy the **API Key** (the key alone identifies the project; no project id is needed).
3. Put them into `.env.local` and into Vercel → Settings → Environment Variables:
   ```
   BROWSERBASE_API_KEY=...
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
- **Proxies only on purpose**: a checkbox, off by default (billed per GB) —
  except for the account's own network, below.
- Every session is ended in `finally`, whatever happens; it also times out by
  itself after 600 s.

## Account network: own proxy and fixed browser profile

`lib/facebook/proxy.ts` decides how every session of a user goes online
(`createSession` and `createManualSession` both ask `resolveSessionNetwork`):

1. **The account has its own proxy** (`FbAccount.proxyEnc`) → Browserbase
   `proxies: [{ type: "external", server, username, password }]`, in the
   Browserbase region nearest the account's time zone (Eastern/Central US →
   `us-east-1`, Mountain/Pacific → `us-west-2`).
2. **No proxy, but a default city or ZIP** → Browserbase's residential pool
   located there: `{ type: "browserbase", geolocation: { country: "US", city,
   state } }` ("Houston, TX" gives city and state; "Houston" the city only).
   Billed per GB of traffic.
3. **Neither** → as before: no proxy (unless the agent task asked for one),
   region `us-west-2` (`BROWSER_REGION`).

Assign a proxy (operator, from a machine with the production database URL and
`FB_SESSION_KEY` in `.env.local`):

```
npm run fb:proxy -- --user <userId|email> --server <host:port> --username <u> --password <p> --label "Houston, TX · 203.0.113.7"
npm run fb:proxy -- --user <userId|email>     # show what is assigned (no secrets)
```

The proxy is stored AES-256-GCM encrypted with `FB_SESSION_KEY` (32 bytes, hex
or base64). That key must then be set in Vercel too, and never changed: stored
proxies would no longer decrypt.

**Browser profile.** The first session of an account writes
`FbAccount.browserProfile = { timezone, locale: "en-US", viewport }` (the
account's time zone at that moment); it is never changed afterwards, only read.
Browserbase has no setting for time zone or locale, so bot jobs and Connect
Facebook apply them over CDP (`applyBrowserProfile`: `Emulation.setTimezoneOverride`
and `setLocaleOverride`, on every tab) before the first navigation.
Limitation: the overrides last as long as the app's CDP connection. Bot jobs
hold it for the whole job; Connect Facebook drops it right after opening the
login page, so while the user logs in by hand in the live view the browser
shows Browserbase's own time zone.

## Facebook bot cron

`/api/cron/fb-bot` runs `botTick({ cleanup: true })`: plans group posts and
listing lookups, runs every due job of every account (`plannedAt <= now`),
deletes old screenshots. It is safe to run often: claiming a job is atomic
(`queue.ts`), planned jobs have a `dedupeKey` (`scheduler.ts`), and a post is
not repeated after its Post click (`handlers/groupPost.ts`).

**Frequency.** For posts to go out at their planned time with the app closed,
the tick must run about every 15 minutes (`*/15 * * * *`). Between ticks jobs
only run when the app kicks the queue, i.e. while someone has it open.

**Now: once a day** (`0 14 * * *`), because the project is on the Vercel Hobby
plan, which allows cron at most once a day (`vercel.json` takes no comments, so
the note lives here). For live schedules either:

- **Vercel Pro**: change the `/api/cron/fb-bot` schedule in `vercel.json` to
  `*/15 * * * *`; or
- **an external scheduler** (e.g. Upstash QStash) calling
  `GET https://www.auction-flip.com/api/cron/fb-bot` every 15 minutes with the
  header `Authorization: Bearer $CRON_SECRET` (the route checks it with
  `timingSafeEqual`).

**A missed tick loses nothing**: the next tick claims every job whose
`plannedAt` has passed. A job that is now outside its car's posting hours is
rejected by the guard (`guards.ts`) instead of posting at the wrong time.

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
