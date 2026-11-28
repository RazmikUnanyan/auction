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
  `components/facebook/`, and later `worker/`.
- **Data:** Prisma models prefixed `Fb` and added by the migration
  `20261128120000_add_facebook_module`. The older `FbInquiry`, `FbPriceSnapshot`
  and `FbClickSnapshot` models belong to the auction flow, not to this module.
- **Access:** only users with the FB role (`FB_FEATURES_EMAILS`, or the admin)
  can see the module. For everyone else it returns 404.
- **Auction list hook:** the single change to the auction flow is
  "Add to Facebook", a row action plus a bulk button for selected cars.
  It copies the VIN, data and photos into an `FbCar`. Nothing stays linked
  except `sourceAuctionCarId`. If the VIN is already in your list, it opens
  that car instead of creating a copy.

### Status

| Phase | Scope | State |
|---|---|---|
| 1 | Schema, overview, cars (VIN decode + cache, photos, AI description), Add to Facebook | done |
| 2 | Worker (Railway), job claiming, guards, Connect Facebook via noVNC | — |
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
| `WORKER_SECRET` | app, worker | Shared secret between the app and the worker. |
| `WORKER_PUBLIC_URL` | app | Public URL of the worker, used for noVNC. |
| `DATABASE_URL` | worker | Direct Postgres connection (`FOR UPDATE SKIP LOCKED`). |
| `FB_MAX_POSTS_PER_HOUR` | worker | Global cap on group posts per hour. Defaults to 6. |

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
