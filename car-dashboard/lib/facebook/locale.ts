import { getLocale } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing, type Locale } from "@/i18n/routing";

// The /facebook module lives under app/[locale] like the rest of the app; the
// locale comes from the URL (/facebook, /ru/facebook, /es/facebook).
export async function getFbLocale(): Promise<Locale> {
    const value = await getLocale();
    return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
}
