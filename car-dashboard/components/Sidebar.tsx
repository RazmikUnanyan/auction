"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
    { href: "/", label: "Дашборд", icon: "🚗" },
    { href: "/cars/new", label: "Добавить машину", icon: "➕" },
    { href: "/analysis", label: "Анализ ИИ", icon: "🤖" },
];

export default function Sidebar() {
    const pathname = usePathname();

    return (
        <aside className="sidebar">
            <div className="sidebar-brand">
                <span className="sidebar-brand-icon">🏁</span>
                <div>
                    <div className="sidebar-brand-title">Auction Flip</div>
                    <div className="sidebar-brand-subtitle">Car Dashboard</div>
                </div>
            </div>

            <nav className="sidebar-nav">
                {NAV_ITEMS.map((item) => {
                    const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            className={"sidebar-link" + (active ? " active" : "")}
                        >
                            <span className="sidebar-link-icon">{item.icon}</span>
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
    );
}