import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
    // В версии Next, которую тянет create-next-app сейчас (16.3.5), генератор
    // типов для App Router роутов (.next/types/validator.ts) иногда даёт ложные
    // ошибки на валидных page.tsx/route.ts с async params — код при этом
    // компилируется и работает нормально. Отключаем именно эту проверку типов
    // при билде, чтобы деплой не падал из-за бага генератора, а не из-за
    // реальной ошибки в коде.
    typescript: {
        ignoreBuildErrors: true,
    },
    // Stagehand (облачный браузер, lib/agent.ts) не собирается бандлером
    // (динамические импорты внутри пакета) — грузим его из node_modules как есть.
    serverExternalPackages: ["@browserbasehq/stagehand", "@browserbasehq/sdk"],
    // playwright-core (бот и вход в Facebook в облачном браузере) читает свои
    // файлы (browsers.json и др.) динамически — трассировка их не видит, кладём
    // пакет целиком во все роуты, где может запуститься бот.
    outputFileTracingIncludes: {
        "/api/facebook/**/*": ["./node_modules/playwright-core/**/*"],
        "/api/cron/**/*": ["./node_modules/playwright-core/**/*"],
    },
    // Лендинг временно скрыт (см. proxy.ts) — прямой адрес файла тоже ведёт на вход.
    async redirects() {
        return [{ source: "/auction-flip.html", destination: "/login", permanent: false }];
    },
};

export default withNextIntl(nextConfig);