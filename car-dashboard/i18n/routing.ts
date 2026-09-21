import { defineRouting } from "next-intl/routing";

// Английский — дефолтный локаль без префикса в URL (/, /analysis, ...),
// русский и испанский — с префиксом (/ru/..., /es/...).
export const routing = defineRouting({
    locales: ["en", "es", "ru"],
    defaultLocale: "en",
    localePrefix: "as-needed",
});

export type Locale = (typeof routing.locales)[number];
