import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";

// Анализ теперь живёт прямо на дашборде (карточки + модалка запуска, см.
// components/CarBoard.tsx) — старые ссылки и закладки на /analysis ведут туда.
export default async function Analysis() {
    redirect({ href: "/", locale: await getLocale() });
}
