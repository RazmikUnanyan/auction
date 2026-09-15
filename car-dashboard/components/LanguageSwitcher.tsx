"use client";

import { useLocale } from "next-intl";
import { ChevronDown, Globe } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

// Название каждого языка даём на нём самом (не переводим) — так его узнают
// даже если текущий интерфейс на другом языке.
const LOCALE_NAMES: Record<Locale, string> = {
    en: "English",
    ru: "Русский",
    es: "Español",
};

export default function LanguageSwitcher() {
    const locale = useLocale();
    const pathname = usePathname();
    const router = useRouter();

    return (
        <div className="lang-select-wrap">
            <Globe size={15} className="lang-select-icon-left" aria-hidden="true" />
            <select
                className="lang-select"
                value={locale}
                aria-label="Language"
                onChange={(e) => router.replace(pathname, { locale: e.target.value as Locale })}
            >
                {routing.locales.map((l) => (
                    <option key={l} value={l}>
                        {LOCALE_NAMES[l]}
                    </option>
                ))}
            </select>
            <ChevronDown size={13} className="lang-select-icon-right" aria-hidden="true" />
        </div>
    );
}
