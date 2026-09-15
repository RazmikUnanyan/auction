"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Flag, LayoutDashboard, Menu, PlusCircle, Sparkles, X } from "lucide-react";

const NAV_ITEMS = [
    { href: "/", label: "Дашборд", icon: LayoutDashboard },
    { href: "/analysis", label: "Анализ ИИ", icon: Sparkles },
    { href: "/market", label: "Рынок", icon: BarChart3 },
    { href: "/cars/new", label: "Добавить машину", icon: PlusCircle },
];

export default function Sidebar() {
    const pathname = usePathname();
    const [mobileOpen, setMobileOpen] = useState(false);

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

    return (
        <>
            <div className="sidebar-topbar">
                <div className="sidebar-brand">
                    <span className="sidebar-brand-icon">
                        <Flag size={18} />
                    </span>
                    <div className="sidebar-brand-title">Auction Flip</div>
                </div>
                <button
                    type="button"
                    className="sidebar-menu-btn"
                    aria-label={mobileOpen ? "Закрыть меню" : "Открыть меню"}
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
                        <Flag size={20} />
                    </span>
                    <div>
                        <div className="sidebar-brand-title">Auction Flip</div>
                        <div className="sidebar-brand-subtitle">Car Dashboard</div>
                    </div>
                </div>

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
                    <div className="sidebar-footer-hint">
                        Сравнение и ИИ-анализ доступны прямо из списка машин — выбери 2+ и нажми «Сравнить».
                    </div>
                </div>
            </aside>
        </>
    );
}
