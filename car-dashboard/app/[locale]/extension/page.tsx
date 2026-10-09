import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";

// Страница расширения переехала: статус и подключение — на главной
// (components/ExtensionStatusBar.tsx), вопросы и ответы — на /faq.
// Старые ссылки на /extension ведут на /faq.
export default async function ExtensionPage() {
    redirect({ href: "/faq", locale: await getLocale() });
}
