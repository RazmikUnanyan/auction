"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { BarChart3, LayoutDashboard, LogOut, Menu, PlusCircle, Puzzle, Settings, ShieldCheck, Sparkles, Wallet, X } from "lucide-react";
import LanguageSwitcher from "@/components/LanguageSwitcher";

export default function Sidebar({ isAdmin = false }: { isAdmin?: boolean }) {
    const pathname = usePathname();
    const t = useTranslations("sidebar");
    const [mobileOpen, setMobileOpen] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);

    const NAV_ITEMS = [
        { href: "/", label: t("nav.dashboard"), icon: LayoutDashboard },
        { href: "/analysis", label: t("nav.analysis"), icon: Sparkles },
        { href: "/expenses", label: t("nav.expenses"), icon: Wallet },
        // { href: "/market", label: t("nav.market"), icon: BarChart3 },
        // { href: "/cars/new", label: t("nav.addCar"), icon: PlusCircle },
        { href: "/extension", label: t("nav.extension"), icon: Puzzle },
        { href: "/settings", label: t("nav.settings"), icon: Settings },
        ...(isAdmin ? [{ href: "/admin", label: t("nav.admin"), icon: ShieldCheck }] : []),
    ];

    // Закрываем мобильное меню при переходе на другую страницу.
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- синхронизация с роутом (внешним источником), не с React-состоянием
        setMobileOpen(false);
    }, [pathname]);

    // Пока меню открыто на мобильном — блокируем скролл фона за бэкдропом.
    useEffect(() => {
        if (!mobileOpen) return;
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") setMobileOpen(false);
        }
        window.addEventListener("keydown", onKeyDown);
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.body.style.overflow = prevOverflow;
        };
    }, [mobileOpen]);

    async function handleLogout() {
        setLoggingOut(true);
        try {
            await fetch("/api/auth/logout", { method: "POST" });
        } finally {
            // Полная навигация: "/" для гостя отдаёт статичный лендинг, а не страницу Next.
            window.location.href = "/";
        }
    }

    if (pathname === "/login" || pathname === "/privacy" || pathname === "/terms") return null;

    return (
        <>
            <div className="sidebar-topbar">
                <div className="sidebar-brand">
                    <span className="sidebar-brand-icon">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-mark.png" alt="" width={26} height={26} className="brand-logo" />
                    </span>
                    <div className="sidebar-brand-title">{t("brandTitle")}</div>
                </div>
                <button
                    type="button"
                    className="sidebar-menu-btn"
                    aria-label={mobileOpen ? t("closeMenu") : t("openMenu")}
                    aria-expanded={mobileOpen}
                    onClick={() => setMobileOpen((v) => !v)}
                >
                    {mobileOpen ? <X size={20} /> : <Menu size={20} />}
                </button>
            </div>

            {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}

            <aside className={"sidebar" + (mobileOpen ? " sidebar-open" : "")}>
                <div className="sidebar-brand">
                    <span className="sidebar-brand-icon">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-mark.png" alt="" width={32} height={32} className="brand-logo" />
                    </span>
                    <div>
                        <div className="sidebar-brand-title">{t("brandTitle")}</div>
                        <div className="sidebar-brand-subtitle">{t("brandSubtitle")}</div>
                    </div>
                </div>

                <LanguageSwitcher />

                <nav className="sidebar-nav">
                    {NAV_ITEMS.map((item) => {
                        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                        const Icon = item.icon
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={"sidebar-link" + (active ? " active" : "")}
                            >
                                <Icon size={17} className="sidebar-link-icon" />
                                {item.label}
                            </Link>
                        );
                    })}
                </nav>

                <div className="sidebar-footer">
                    <button type="button" className="btn btn-ghost btn-sm sidebar-logout" onClick={handleLogout} disabled={loggingOut}>
                        <LogOut size={15} />
                        {t("logout")}
                    </button>
                    <div className="sidebar-footer-hint">{t("footerHint")}</div>
                    <div className="sidebar-legal">
                        <Link href="/terms">{t("legalTerms")}</Link>
                        <Link href="/privacy">{t("legalPrivacy")}</Link>
                    </div>
                </div>
            </aside>
        </>
    );
}
