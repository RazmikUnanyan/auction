"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { FbModuleStatus } from "@/lib/facebook/constants";

const TABS = [
    { href: "/facebook", key: "overview", ready: true },
    { href: "/facebook/cars", key: "cars", ready: true },
    { href: "/facebook/groups", key: "groups", ready: false },
    { href: "/facebook/queue", key: "queue", ready: false },
    { href: "/facebook/settings", key: "settings", ready: false },
] as const;

export default function FbNav({ status, alert }: { status: FbModuleStatus; alert: boolean }) {
    const t = useTranslations("facebook.nav");
    const pathname = usePathname();

    return (
        <div className="fbm-nav">
            <nav className="fbm-tabs" aria-label={t("label")}>
                {TABS.map((tab) => {
                    const active = tab.href === "/facebook" ? pathname === "/facebook" : pathname.startsWith(tab.href);
                    return tab.ready ? (
                        <Link key={tab.href} href={tab.href} className={"fbm-tab" + (active ? " is-active" : "")} aria-current={active ? "page" : undefined}>
                            {t(tab.key)}
                        </Link>
                    ) : (
                        <span key={tab.href} className="fbm-tab is-disabled" title={t("soon")}>
                            {t(tab.key)}
                        </span>
                    );
                })}
            </nav>
            <span className={`fbm-chip fbm-chip--${status}`} title={t(`statusHint.${status}`)}>
                {alert && <span className="fbm-chip-dot" aria-hidden />}
                {t(`status.${status}`)}
            </span>
        </div>
    );
}
