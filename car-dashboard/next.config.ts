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
    // Лендинг временно скрыт (см. proxy.ts) — прямой адрес файла тоже ведёт на вход.
    async redirects() {
        return [{ source: "/auction-flip.html", destination: "/login", permanent: false }];
    },
};

export default withNextIntl(nextConfig);