import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

// Old link: everything lives on /facebook now.
export default async function Page() {
    redirect({ href: "/facebook", locale: await getLocale() });
}
