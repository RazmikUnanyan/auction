import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";

// Анализ теперь живёт прямо на дашборде: колонки результата — в общей таблице,
// настройки и запуск — в попапе по кнопке "Анализ" (см. CarTable/AnalysisModal).
// Старые ссылки на /analysis просто ведут на дашборд.
export default async function Analysis() {
    redirect({ href: "/", locale: await getLocale() });
}
