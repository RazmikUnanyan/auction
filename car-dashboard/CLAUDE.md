# car-dashboard

Дашборд для отслеживания аукционных машин: сравнение, отчёты AutoCheck, публикация в Facebook Marketplace.

## Стек
- Next.js (App Router)
- Prisma ORM + PostgreSQL (не SQLite)
- Деплой: Vercel, основной домен — https://www.auction-flip.com
- Связан с расширением auction-to-marketplace-extension (Chrome extension, скрапит CarMax/ADESA/Manheim → Gemini AI → автозаполнение Facebook Marketplace)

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
- API-роуты: `app/api/**/route.ts` (вне `[locale]`, без локализации UI — им локаль не нужна)
- Схема БД: `prisma/schema.prisma` — любые изменения полей проходят через `prisma migrate dev`, никогда не редактируй БД руками
- Переменные окружения — через `.env` (не коммитить), см. `.env.example`

## Локализация (i18n)
- Библиотека: `next-intl`. Локали: `en` (дефолт, без префикса в URL), `ru`, `es` (с префиксом `/ru/...`, `/es/...`)
- Страницы живут под `app/[locale]/**`; конфиг — `i18n/routing.ts`, `i18n/navigation.ts`, `i18n/request.ts`, `proxy.ts` (бывший middleware.ts)
- Переводы — `messages/{en,ru,es}.json`, все три файла должны иметь одинаковый набор ключей
- В клиентских/серверных компонентах — `useTranslations`/`getTranslations` из `next-intl`; ссылки и роутинг — `Link`/`useRouter`/`usePathname` из `@/i18n/navigation` (не из `next/link`/`next/navigation`), они сами подставляют текущую локаль
- Комментарий ИИ (`aiComment` в `lib/gemini.ts`) пишется на языке интерфейса, выбранном пользователем (en/es/ru, передаётся как `locale` в `/api/analyze`), по умолчанию английский; остальной вывод Gemini (titleStatus и т.п.) не локализован
- Переключатель языка — `components/LanguageSwitcher.tsx` в сайдбаре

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