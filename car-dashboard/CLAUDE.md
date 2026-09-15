# car-dashboard

Дашборд для отслеживания аукционных машин: сравнение, отчёты AutoCheck, публикация в Facebook Marketplace.

## Стек
- Next.js (App Router)
- Prisma ORM + PostgreSQL (не SQLite)
- Деплой: Vercel — https://car-dashboard-five-mu.vercel.app
- Связан с расширением auction-to-marketplace-extension (Chrome extension, скрапит CarMax/ADESA → Gemini AI → автозаполнение Facebook Marketplace)

## Команды
```bash
npm run dev            # локальный запуск
npm run build           # прод-сборка
npx prisma studio        # просмотр БД
npx prisma migrate dev  # миграции в dev
npx prisma generate     # regenerate Prisma client после правки schema.prisma
npm run lint
```

## Структура и конвенции
- API-роуты: `app/api/**/route.ts`
- Схема БД: `prisma/schema.prisma` — любые изменения полей проходят через `prisma migrate dev`, никогда не редактируй БД руками
- Переменные окружения — через `.env` (не коммитить), см. `.env.example`

## Что не трогать без явного запроса
- `prisma/migrations/` — не редактировать существующие миграции задним числом
- Секреты, ключи API, `.env*`

## Текущие фичи в работе / бэклог
- Кнопка "Compare cars" на дашборде
- Захват ссылки на AutoCheck-отчёт (со страницы карточки авто) в БД
- Публикация листингов из дашборда в Facebook (интеграция с auction-to-marketplace-extension)

## Стиль кода
- TypeScript строго, без `any` без необходимости
- Формулировки коммитов — коротко и по делу, на английском