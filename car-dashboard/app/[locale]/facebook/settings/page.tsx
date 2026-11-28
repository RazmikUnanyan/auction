import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

export default async function Page() {
    redirect({ href: { pathname: "/facebook", query: { settings: "1" } }, locale: await getLocale() });
}
