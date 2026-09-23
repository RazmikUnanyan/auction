"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import type { ArchivedCar } from "@/lib/admin-archived-cars";
import { SectionTitle } from "@/components/ui/Kpi";

// Превью архивной машины — отдельный эндпоинт от обычного CarThumb
// (components/ui/CarThumb.tsx), тот проверяет владельца по userId, а тут
// архив общий на всех пользователей (см. app/api/admin/cars/[id]/thumbnail).
function ArchivedCarThumb({ carId, hasPhoto }: { carId: string; hasPhoto: boolean }) {
    const [errored, setErrored] = useState(false);
    if (!hasPhoto || errored) {
        return <div className="thumb" style={{ background: "var(--neutral-bg)" }} />;
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={`/api/admin/cars/${carId}/thumbnail`}
            alt=""
            className="thumb"
            loading="lazy"
            onError={() => setErrored(true)}
        />
    );
}

export default function AdminArchivedCars({ cars }: { cars: ArchivedCar[] }) {
    const t = useTranslations("admin");
    const locale = useLocale();
    const dateFormatter = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric" });

    const [search, setSearch] = useState("");
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return cars;
        return cars.filter((c) => {
            const haystack = [c.year, c.make, c.model, c.trim, c.vin, c.userEmail, c.aiComment]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();
            return haystack.includes(q);
        });
    }, [cars, search]);

    return (
        <div className="card" style={{ padding: 20, marginBottom: 16 }}>
            <SectionTitle title={t("archivedTitle")} subtitle={t("archivedSubtitle", { count: cars.length })} />

            {cars.length === 0 ? (
                <div style={{ fontSize: 13.5, color: "var(--text-muted)" }}>{t("archivedEmpty")}</div>
            ) : (
                <>
                    <input
                        className="input"
                        style={{ maxWidth: 280, marginBottom: 12 }}
                        placeholder={t("archivedSearchPlaceholder")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                    {filtered.length === 0 ? (
                        <div style={{ fontSize: 13.5, color: "var(--text-muted)" }}>{t("archivedNoResults")}</div>
                    ) : (
                        <div className="table-wrap">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th style={{ cursor: "default" }}></th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.car")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.vin")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.mileage")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.mmr")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.price")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.soldPrice")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.demand")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.aiComment")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.owner")}</th>
                                        <th style={{ cursor: "default" }}>{t("archivedHeaders.archivedAt")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.map((c) => (
                                        <tr key={c.id}>
                                            <td>
                                                <ArchivedCarThumb carId={c.id} hasPhoto={c.hasPhoto} />
                                            </td>
                                            <td>
                                                {[c.year, c.make, c.model].filter(Boolean).join(" ") || "—"}
                                                {c.trim && <div style={{ color: "var(--text-muted)", fontSize: 12 }}>{c.trim}</div>}
                                            </td>
                                            <td className="mono">{(c.vin || "").slice(-6) || "—"}</td>
                                            <td>{c.mileage ? `${Number(c.mileage).toLocaleString()} mi` : "—"}</td>
                                            <td>{c.mmr ? `$${Number(c.mmr).toLocaleString()}` : "—"}</td>
                                            <td>{c.price ? `$${Number(c.price).toLocaleString()}` : "—"}</td>
                                            <td>{c.soldPrice !== null ? `$${Math.round(c.soldPrice).toLocaleString()}` : "—"}</td>
                                            <td>{c.demandCount > 0 ? <span className="badge badge-success">{c.demandCount}</span> : "—"}</td>
                                            <td
                                                style={{
                                                    maxWidth: 260,
                                                    overflow: "hidden",
                                                    textOverflow: "ellipsis",
                                                    whiteSpace: "nowrap",
                                                    fontSize: 12.5,
                                                    color: "var(--text-muted)",
                                                }}
                                                title={c.aiComment ?? undefined}
                                            >
                                                {c.aiComment || "—"}
                                            </td>
                                            <td style={{ fontSize: 12.5 }}>{c.userEmail}</td>
                                            <td style={{ fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                                {dateFormatter.format(new Date(c.archivedAt))}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
