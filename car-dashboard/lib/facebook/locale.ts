import { cookies } from "next/headers";
import { hasLocale } from "next-intl";
import { routing, type Locale } from "@/i18n/routing";

// The /facebook module lives outside app/[locale] (its own root layout, no
// locale prefix in the URL). The language comes from the NEXT_LOCALE cookie
// that the main app's language switcher sets; English by default.
export async function getFbLocale(): Promise<Locale> {
    const value = (await cookies()).get("NEXT_LOCALE")?.value;
    return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
}
