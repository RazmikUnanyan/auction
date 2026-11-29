# Car Dashboard

Next.js + Prisma dashboard для машин, собранных расширением Auction → FB Marketplace.

## Локальный запуск

```bash
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

Открой http://localhost:3000 — там уже будет форма добавления машины и список.

По умолчанию используется SQLite (файл `prisma/dev.db`), см. `.env`. Этого достаточно
для разработки на своей машине.

## Деплой на Vercel

1. Залей проект в GitHub (`git init && git add . && git commit -m init`, создай репозиторий
   и запушь).
2. На https://vercel.com → Add New → Project → выбери этот репозиторий.
3. **До первого деплоя** база уже настроена на Postgres в `prisma/schema.prisma`
   (`provider = "postgresql"`). Нужна сама база:
   - Создай бесплатную Postgres-базу — проще всего через Vercel: Storage → Create
     Database → Postgres (или Neon/Supabase, если хочешь отдельно).
   - Скопируй строку подключения (`DATABASE_URL`, вида `postgresql://...`).
   - В Vercel → Settings → Environment Variables добавь `DATABASE_URL` с этим значением.
   - В своём локальном `.env` пропиши ту же строку (или свою локальную Postgres-базу),
     если хочешь разрабатывать локально с той же схемой.
4. Нажми Deploy.
5. После первого деплоя один раз накати миграции на прод-базу:
   ```bash
   DATABASE_URL="<строка подключения из Vercel>" npx prisma migrate deploy
   ```
   (выполнить с локальной машины, один раз).

После деплоя у тебя будет адрес вида `https://car-dashboard-xxxx.vercel.app` —
впиши его в настройках расширения (⚙ → «Адрес твоего dashboard»).

## Как это связано с расширением

- Расширение собирает машину с CarMax / ADESA / Manheim → кнопка **«Отправить в Dashboard»** шлёт
  её в `POST /api/cars` этого приложения.
- В dashboard можно сравнивать машины, смотреть отчёт AutoCheck, редактировать
  описание.
- Кнопка **«Опубликовать в Facebook»** в dashboard открывает страницу создания
  объявления на Facebook Marketplace со спец-параметрами в ссылке
  (`?fillFromApp=<id>&apiBase=<адрес dashboard>`). Расширение (fb-fill.js)
  видит эти параметры, подтягивает данные машины напрямую из dashboard через
  `GET /api/cars/[id]` и заполняет форму — как раньше, но без необходимости
  сначала собирать машину заново в попапе.

## Что в дашборде сейчас

- Таблица машин: сортировка по клику на заголовок (марка, год, пробег, MMR, цена),
  поиск по VIN/марке/модели, фильтр по статусу и марке.
- Сводные карточки сверху: количество машин, средний MMR, сколько опубликовано/продано.
- Чекбоксы + кнопка «Сравнить» — сравнение выбранных машин бок о бок.
- Карточка машины: фото, характеристики, MMR, повреждения, опции, ссылка на
  отчёт AutoCheck и на исходную страницу аукциона.

## Дальнейшие шаги (не в этой итерации)

- AI-анализ машин (например, эндпоинт `/api/analyze`, который прогоняет список
  машин через Gemini/другую модель и подсвечивает самые перспективные по
  соотношению MMR/пробег/повреждения) — легко добавить поверх текущей схемы,
  когда накопится достаточно данных для анализа.
- Более гибкие статусы (сейчас new/listed/sold) и история цен.

## Facebook module

An isolated module at `/facebook`: your own list of cars for Facebook, publishing
to Marketplace and sharing listings to the groups you pick. It works even if the
auction part of the app is never used.

- **Code:** `app/[locale]/(facebook)/facebook/`, `app/api/facebook/`, `lib/facebook/`,
  `components/facebook/`, `worker/`.
- **Data:** Prisma models prefixed `Fb` and added by the migration
  `20261128120000_add_facebook_module`. The older `FbInquiry`, `FbPriceSnapshot`
  and `FbClickSnapshot` models belong to the auction flow, not to this module.
- **Isolation:** the module has its own root layout (`app/(facebook)/layout.tsx`):
  no app sidebar, extension pairing or Meta Pixel, and nothing in the auction
  pages links to it. You open it directly at `/facebook`. `proxy.ts` skips
  next-intl for `/facebook`, and the language comes from the `NEXT_LOCALE` cookie.
- **Access:** only users with the FB role (`FB_FEATURES_EMAILS`, or the admin)
  can see the module. For everyone else it returns 404.

### Status

| Phase | Scope | State |
|---|---|---|
| 1 | Schema, overview, cars (VIN decode + cache, photos, AI description), Add to Facebook | done |
| 2 | Local worker, job claiming, guards + URL guard (tested), Connect Facebook, checkpoint handling | done (local; Railway/noVNC later) |
| 3 | Sync groups, classification, groups page | — |
| 4 | Publish to Marketplace | — |
| 5 | Scheduler, group posts, queue, history | — |

### Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | app, worker | Gemini key (already used by the app). |
| `GEMINI_MODEL` | app, worker | Flash-class model. Defaults to `gemini-3.1-flash-lite`. |
| `AI_DAILY_TOKEN_LIMIT` | app, worker | Hard daily token cap per user. Defaults to 200000. Once it's reached, the AI features say so and everything else keeps working. |
| `BLOB_READ_WRITE_TOKEN` | app | **Required in production too.** Client photo uploads sign their tokens with it; OIDC alone is not enough. |
| `FB_SESSION_KEY` | worker | 32-byte hex key (`openssl rand -hex 32`) for AES-256-GCM encryption of the Facebook session. |
| `WORKER_SECRET` | app, worker | Shared secret between the app and the worker's live view server (32+ characters). Required once the worker runs on a server. |
| `WORKER_PUBLIC_URL` | app | HTTPS URL of the worker's live view (e.g. `https://bot.example.com`). Unset = `http://127.0.0.1:3101` (worker on the same machine). |
| `DATABASE_URL` | worker | Direct Postgres connection (`FOR UPDATE SKIP LOCKED`). |
| `FB_MAX_POSTS_PER_HOUR` | worker | Cap on group posts per account per hour. Defaults to 6. |
| `WORKER_LIVE_HOST` | worker | Address of the live view server. `127.0.0.1` locally, `0.0.0.0` in Docker (then `WORKER_SECRET` is enforced). |
| `WORKER_REQUIRE_PROXY` | worker | `true` on servers: an account without its own proxy never reaches Facebook. |

### Token economy (implemented so far)

- **Descriptions:** one call per car, with thinking at its minimum and
  `maxOutputTokens` set to 400. The input is a compact JSON of the non-empty
  fields only. The result is cached by `descriptionInputHash`, so clicking
  "Generate" on a car whose data hasn't changed returns the saved text
  without an AI call. "Regenerate" is the only way to force a new call.
- **Usage log:** every call, and every cache hit, is written to `FbAiUsage`.
- **VIN decoding:** handled by NHTSA vPIC, never by AI, and cached forever in
  `FbVinCache`.

### Development

```bash
npm run typecheck   # tsc --noEmit (next build ignores type errors, see next.config.ts)
npm test            # vitest: lib/**/*.test.ts, worker/**/*.test.ts
npm run lint
```

### Run locally (all steps)

1. **Environment.** Put these in `car-dashboard/.env.local`, which is gitignored
   and read by both Next.js and the worker:
   ```bash
   vercel env pull .env.local --environment=production   # GEMINI_API_KEY, BLOB_READ_WRITE_TOKEN, ...
   ```
   Then add:
   ```
   FB_FEATURES_EMAILS=you@example.com    # your login email: opens /facebook
   FB_SESSION_KEY=<64 hex chars>         # node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   The worker uses `PRISMA_DATABASE_URL` when `DATABASE_URL` is not set.
2. **Browser for the worker** (one time): `npx playwright install chromium`.
3. **Two terminals.** Run `npm run dev` for the app and `npm run worker` for the bot.
4. **Connect Facebook.** Open `http://localhost:3000/facebook` (sidebar →
   **Facebook**) and click **Connect Facebook**. The bot's browser appears in the
   **Bot browser** panel on the right and opens large: log in there yourself
   (clicks and typing go to the bot browser) and pass 2FA if Facebook asks. The
   worker sees the logged-in cookie, saves the session encrypted with
   AES-256-GCM, and closes the page. The status changes to *Connected*.
   The Chromium window itself stays off-screen; set `WORKER_SHOW_WINDOW=true`
   to see it on the desktop instead.
5. **Checkpoint.** If Facebook shows a checkpoint, 2FA, captcha or
   "suspicious activity" screen during a job, the account changes to
   *Verification needed* and all its jobs wait. Click **Resolve now**: your
   session opens in the Bot browser panel, you finish the check, and the bot
   resumes. The bot never tries to bypass it. While the bot works on its own,
   the panel is view-only.
6. **Stop the worker** with Ctrl+C. A job that was running is marked failed with
   "Retry it".

Without `npm run worker`, a queued job stays queued, and after 15 s the UI shows
"Is the worker running?".

### Run the bot on a server (works while users are offline)

The bot posts on schedule only while a worker runs. On a server it runs 24/7,
independently of the users' computers. One server serves many accounts; every
account goes out through **its own static residential proxy** (a steady home
IP in the user's city) with fixed browser parameters, so Facebook always sees
the same "computer" for the account, never the server's data-centre IP.

1. **Server.** Any Linux VPS with Docker (2 vCPU / 4 GB RAM is plenty for a
   start), plus a DNS A record, e.g. `bot.example.com`, pointing at it.
2. **Configure.** On the server, in `car-dashboard/`:
   ```bash
   cp deploy/worker/worker.env.example deploy/worker/worker.env   # fill it in
   docker compose -f deploy/worker/docker-compose.yml up -d --build
   ```
   This starts the worker (headed Chromium on a virtual display, restarts on
   failure) and Caddy, which gets an HTTPS certificate for `WORKER_DOMAIN`.
   `https://<WORKER_DOMAIN>/health` answers `{"ok":true,…}`.
3. **Connect the app.** In Vercel env set `WORKER_PUBLIC_URL=https://<WORKER_DOMAIN>`
   and `WORKER_SECRET` (the same value as in `worker.env`), then redeploy. The
   **Bot browser** panel on the site now shows the server's browser; users log
   in to Facebook and resolve checks there, from any device.
4. **Give each account its proxy** before it connects (`WORKER_REQUIRE_PROXY=true`
   blocks accounts without one):
   ```bash
   npm run fb:proxy -- list
   npm run fb:proxy -- set user@example.com http://login:pass@gate.provider.com:7000
   ```
   `set` checks the proxy and prints where its IP is; the proxy is stored
   encrypted with `FB_SESSION_KEY`. Keep one proxy per account for its whole
   life: changing it needs `--force`. Settings → Facebook shows the account's
   connection ("Houston, TX · 203.0.113.7").
5. **Exactly one worker per database for now.** Stop `npm run worker` on your
   computer once the server worker runs. (The queue already supports several
   workers, but the live view panel talks to one `WORKER_PUBLIC_URL`; more
   servers need live-view routing per account first.)

Updating: `git pull`, then the same `docker compose … up -d --build`.

### Bot safety (worker/)

- **Allowed jobs:** the whitelist lives in `lib/facebook/jobs.ts`.
  `connect_account` is the local replacement for the noVNC login session: the
  worker only opens the login page and reads cookies.
- **Checks before the browser opens:** `worker/guards.ts`
  (`assertJobAllowed`) checks ownership, car and group state, frequency,
  daily limit, exclusions, the user trigger, account status and pause. A
  failed check sets the job to `rejected` with a readable reason.
- **URL guard:** `worker/urlGuard.ts` blocks main-frame navigations outside
  the per-job allowlist at the network level.
- **Retries:** only timeouts and network errors are retried (2 retries,
  backoff). Checkpoints and guard violations are never retried.
- **Tests:** `npm test` covers `worker/__tests__/guards.test.ts`,
  `urlGuard.test.ts` and `crypto.test.ts`.
