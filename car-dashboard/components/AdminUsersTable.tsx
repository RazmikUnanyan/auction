"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AdminUserRow } from "@/lib/admin-users-list";
import { SectionTitle } from "@/components/ui/Kpi";

const PAGE_SIZE = 20;

export default function AdminUsersTable({ users }: { users: AdminUserRow[] }) {
    const t = useTranslations("admin");
    const locale = useLocale();
    const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric" }), [locale]);

    const [search, setSearch] = useState("");
    const [page, setPage] = useState(0);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return users;
        return users.filter((u) => u.email.toLowerCase().includes(q));
    }, [users, search]);

    const connectedCount = useMemo(() => users.filter((u) => u.extensionConnected).length, [users]);

    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    // На случай если текущая страница стала пустой после смены поискового
    // запроса (переключаем страницу прямо в onChange, а не отдельным
    // эффектом) — не выходим за пределы диапазона.
    const safePage = Math.min(page, pageCount - 1);
    const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

    function handleSearchChange(value: string) {
        setSearch(value);
        setPage(0);
    }

    return (
        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
            <SectionTitle title={t("usersTableTitle")} subtitle={t("usersTableSubtitle", { count: filtered.length })} />

            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 10 }}>
                {t("extensionSummary", { connected: connectedCount, total: users.length })}
            </div>

            <input
                className="input"
                style={{ maxWidth: 280, marginBottom: 12 }}
                placeholder={t("usersSearchPlaceholder")}
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
            />

            {pageRows.length === 0 ? (
                <div style={{ fontSize: 13.5, color: "var(--text-muted)" }}>{t("usersTableEmpty")}</div>
            ) : (
                <>
                    <div className="table-wrap">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th style={{ cursor: "default" }}>{t("usersHeaders.email")}</th>
                                    <th style={{ cursor: "default" }}>{t("usersHeaders.signedUp")}</th>
                                    <th style={{ cursor: "default" }}>{t("usersHeaders.cars")}</th>
                                    <th style={{ cursor: "default" }}>{t("usersHeaders.lastActive")}</th>
                                    <th style={{ cursor: "default" }}>{t("usersHeaders.extension")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pageRows.map((u) => (
                                    <tr key={u.id}>
                                        <td>{u.email}</td>
                                        <td style={{ whiteSpace: "nowrap" }}>{dateFormatter.format(new Date(u.createdAt))}</td>
                                        <td>{u.carCount}</td>
                                        <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>
                                            {u.lastActiveAt ? dateFormatter.format(new Date(u.lastActiveAt)) : "—"}
                                        </td>
                                        <td style={{ whiteSpace: "nowrap" }}>
                                            {u.extensionConnected ? (
                                                <span style={{ color: "var(--success-text)", fontWeight: 600 }} title={t("extensionConnectedHint")}>
                                                    ✓ {t("extensionConnected")}
                                                </span>
                                            ) : (
                                                <span style={{ color: "var(--text-muted)" }}>{t("extensionNotConnected")}</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {pageCount > 1 && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 14 }}>
                            <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setPage((p) => Math.max(0, p - 1))}
                                disabled={safePage === 0}
                                aria-label={t("usersPagePrev")}
                            >
                                <ChevronLeft size={14} />
                            </button>
                            <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                                {t("usersPageOf", { page: safePage + 1, total: pageCount })}
                            </span>
                            <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                                disabled={safePage >= pageCount - 1}
                                aria-label={t("usersPageNext")}
                            >
                                <ChevronRight size={14} />
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
