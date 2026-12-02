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
  `components/facebook/`, `lib/facebook/bot/` (the bot).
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
| 2 | Bot in the cloud browser (Browserbase), job claiming, guards + URL guard (tested), Connect Facebook, checkpoint handling | done |
| 3 | Sync groups, classification, groups page | — |
| 4 | Publish to Marketplace | — |
| 5 | Scheduler, group posts, queue, history | — |

### Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | app | Gemini key (already used by the app). |
| `GEMINI_MODEL` | app | Flash-class model. Defaults to `gemini-3.1-flash-lite`. |
| `AI_DAILY_TOKEN_LIMIT` | app | Hard daily token cap per user. Defaults to 200000. Once it's reached, the AI features say so and everything else keeps working. |
| `BLOB_READ_WRITE_TOKEN` | app | **Required in production too.** Client photo uploads sign their tokens with it; OIDC alone is not enough. Bot screenshots go there too. |
| `BROWSERBASE_API_KEY` | app | The cloud browser (Browserbase) the bot and Connect Facebook run in. |
| `BROWSERBASE_EXTENSION_ID` | app | The no-passkey extension (`browser-extension/`, `npm run bb:extension`). |
| `CRON_SECRET` | app | Vercel Cron auth (`/api/cron/fb-bot`). |
| `FB_MAX_POSTS_PER_HOUR` | app | Global cap on group posts per hour. Defaults to 6. |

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
npm test            # vitest: lib/**/*.test.ts
npm run lint
```

### How the bot runs

There is no separate worker: the bot runs inside the app's Vercel functions, in
the user's own cloud browser (a Browserbase session in the user's context, where
the Facebook login lives).

1. **Connect Facebook.** Click **Connect Facebook**: facebook.com/login opens in
   the **Bot browser** panel. Log in there yourself (2FA included); the window
   closes once the login cookie is there. The login stays in your cloud browser
   context; nothing is stored in the database.
2. **Jobs.** A click (publish, mark sold, sync groups, find listing) queues a
   job and the same function runs it right after responding (`waitUntil`,
   up to 300 s). While it runs, the panel shows the bot's browser (view only,
   **Take control** to step in).
3. **Schedule.** Group posts and listing lookups are planned and run by
   `/api/cron/fb-bot` (Vercel Cron, `vercel.json`) and, while the Facebook page
   is open, by its activity poll.
4. **Checkpoint.** If Facebook shows a checkpoint, 2FA, captcha or "suspicious
   activity" screen during a job, the account changes to *Verification needed*
   and all its jobs wait. Click **Resolve now**: your session opens in the panel,
   you finish the check. The bot never tries to bypass it.

Locally: `npm run dev` with `BROWSERBASE_API_KEY`, `BROWSERBASE_EXTENSION_ID`
and the database in `.env.local` (`vercel env pull .env.local`).

### Bot safety (lib/facebook/bot/)

- **Allowed jobs:** the whitelist lives in `lib/facebook/jobs.ts`. The bot
  never opens the login page: the user logs in themselves.
- **Checks before the browser opens:** `lib/facebook/bot/guards.ts`
  (`assertJobAllowed`) checks ownership, car and group state, frequency,
  daily limit, exclusions, the user trigger, account status and pause. A
  failed check sets the job to `rejected` with a readable reason.
- **URL guard:** `lib/facebook/bot/urlGuard.ts` blocks main-frame navigations outside
  the per-job allowlist at the network level.
- **Retries:** only timeouts and network errors are retried (2 retries,
  backoff). Checkpoints and guard violations are never retried.
- **Tests:** `npm test` covers `lib/facebook/bot/__tests__/` (guards, URL
  guard, scheduler, selectors on saved page snapshots).
