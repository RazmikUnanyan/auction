"use client";

import { useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AdminUserStats } from "@/lib/admin-stats";
import { KpiCard, SectionTitle } from "@/components/ui/Kpi";

function fmtPct(n: number | null, digits = 0) {
    if (n === null || Number.isNaN(n)) return "—";
    return `${n.toFixed(digits)}%`;
}

// Для дельт роста (WoW/MoM) — со знаком, "+" явно показывает рост.
function fmtDeltaPct(n: number | null, digits = 0) {
    if (n === null || Number.isNaN(n)) return "—";
    const sign = n > 0 ? "+" : "";
    return `${sign}${n.toFixed(digits)}%`;
}

function growthAccent(n: number | null): "success" | "danger" | undefined {
    if (n === null) return undefined;
    return n >= 0 ? "success" : "danger";
}

// Ретеншн — это доля (всегда >= 0), а не рост, поэтому growthAccent (который
// красит "любое неотрицательное" зелёным) сюда не подходит — иначе даже 5%
// ретеншена красились бы зелёным. Порог 50% — грубая, но осмысленная
// граница "скорее удерживаем" / "скорее теряем".
function retentionAccent(n: number | null): "success" | "danger" | undefined {
    if (n === null) return undefined;
    return n >= 50 ? "success" : "danger";
}

// "MM/DD" — короткая подпись для оси X дневных рядов (даты приходят как
// "YYYY-MM-DD" из lib/admin-stats.ts).
function shortDate(isoDate: string) {
    const [, m, d] = isoDate.split("-");
    return `${m}/${d}`;
}

export default function AdminUsersPage({ stats }: { stats: AdminUserStats }) {
    const t = useTranslations("admin");

    return (
        <div>
            <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                <SectionTitle title={t("signupsTitle")} subtitle={t("signupsSubtitle")} />
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                        gap: 12,
                        marginBottom: 20,
                    }}
                >
                    <KpiCard label={t("periods.day")} value={String(stats.signups.day)} />
                    <KpiCard label={t("periods.week")} value={String(stats.signups.week)} />
                    <KpiCard label={t("periods.month")} value={String(stats.signups.month)} />
                    <KpiCard label={t("periods.year")} value={String(stats.signups.year)} />
                </div>

                <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={stats.signupsSeries} margin={{ left: 0, right: 16, top: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} interval={4} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={28} />
                        <Tooltip
                            labelFormatter={(label) => shortDate(String(label))}
                            formatter={(value) => [String(value), t("signupsTitle")]}
                            contentStyle={{ fontSize: 12, borderRadius: 8 }}
                        />
                        <Bar dataKey="count" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                </ResponsiveContainer>
            </div>

            <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                <SectionTitle title={t("activesTitle")} subtitle={t("activesSubtitle")} />
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                        gap: 12,
                        marginBottom: 20,
                    }}
                >
                    <KpiCard label={t("periods.day")} value={String(stats.actives.day)} />
                    <KpiCard label={t("periods.week")} value={String(stats.actives.week)} />
                    <KpiCard label={t("periods.month")} value={String(stats.actives.month)} />
                    <KpiCard label={t("periods.year")} value={String(stats.actives.year)} />
                </div>

                <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={stats.activesSeries} margin={{ left: 0, right: 16, top: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} interval={4} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={28} />
                        <Tooltip
                            labelFormatter={(label) => shortDate(String(label))}
                            formatter={(value) => [String(value), t("activesTitle")]}
                            contentStyle={{ fontSize: 12, borderRadius: 8 }}
                        />
                        <Bar dataKey="count" fill="var(--success-text)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                </ResponsiveContainer>
            </div>

            <div className="card" style={{ padding: 20, marginBottom: 16 }}>
                <SectionTitle title={t("monthlyTrendTitle")} subtitle={t("monthlyTrendSubtitle")} />
                <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={stats.signupsMonthly} margin={{ left: 0, right: 16, top: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={28} />
                        <Tooltip
                            formatter={(value) => [String(value), t("signupsTitle")]}
                            contentStyle={{ fontSize: 12, borderRadius: 8 }}
                        />
                        <Bar dataKey="count" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                </ResponsiveContainer>
            </div>

            <div className="card" style={{ padding: 20 }}>
                <SectionTitle title={t("vc.title")} subtitle={t("vc.subtitle")} />
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                        gap: 12,
                    }}
                >
                    <KpiCard label={t("vc.dauMau")} value={fmtPct(stats.vc.dauMauPct, 1)} />
                    <KpiCard label={t("vc.wauMau")} value={fmtPct(stats.vc.wauMauPct, 1)} />
                    <KpiCard
                        label={t("vc.signupGrowthWoW")}
                        value={fmtDeltaPct(stats.vc.signupGrowthWoWPct)}
                        accent={growthAccent(stats.vc.signupGrowthWoWPct)}
                    />
                    <KpiCard
                        label={t("vc.signupGrowthMoM")}
                        value={fmtDeltaPct(stats.vc.signupGrowthMoMPct)}
                        accent={growthAccent(stats.vc.signupGrowthMoMPct)}
                    />
                    <KpiCard
                        label={t("vc.retention30d")}
                        value={fmtPct(stats.vc.retention30dPct, 0)}
                        accent={retentionAccent(stats.vc.retention30dPct)}
                    />
                    <KpiCard
                        label={t("vc.avgActiveDays")}
                        value={stats.vc.avgActiveDaysPerActiveUser30d === null ? "—" : stats.vc.avgActiveDaysPerActiveUser30d.toFixed(1)}
                    />
                </div>
            </div>
        </div>
    );
}
