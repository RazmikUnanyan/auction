"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";

function fmt(n: number | null | undefined) {
    if (n === null || n === undefined || Number.isNaN(n)) return "—";
    return "$" + Math.round(n).toLocaleString();
}

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
    return (
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: "1px solid var(--border)", fontSize: 13.5 }}>
            <span style={{ color: "var(--text-muted)" }}>{label}</span>
            <span style={{ fontWeight: strong ? 700 : 600, textAlign: "right" }}>{value || "—"}</span>
        </div>
    );
}

// Полный результат ИИ-анализа одной машины — в таблице дашборда видны только
// ставки, прибыль и риск, остальное (титул, отзывы, владельцы, комиссии,
// комментарий) открывается здесь по клику на бейдж риска.
export default function AnalysisDetailsModal({
    car,
    onRemove,
    onClose,
}: {
    car: CarWithParsed;
    onRemove: () => Promise<void>;
    onClose: () => void;
}) {
    const t = useTranslations("analysis");
    const tRisk = useTranslations("riskLevels");
    const tCommon = useTranslations("common");
    const [removing, setRemoving] = useState(false);
    const profit = car.aiExpectedProfit ?? 0;

    async function remove() {
        if (!confirm(t("removeConfirm", { count: 1 }))) return;
        setRemoving(true);
        try {
            await onRemove();
        } finally {
            setRemoving(false);
        }
    }

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-panel" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                        {car.year} {car.make} {car.model} {car.trim}
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tCommon("cancel")}>
                        <X size={16} />
                    </button>
                </div>

                <div className="modal-body">
                    <Row label={t("headers.titleAccident")} value={car.aiTitleStatus} />
                    <Row label={t("headers.openRecalls")} value={car.aiOpenComplaints} />
                    <Row label={t("headers.owners")} value={car.aiOwnersCount} />
                    <Row label={t("headers.mmr")} value={car.mmr ? `$${car.mmr}` : null} />
                    <Row label={t("headers.minBid")} value={fmt(car.aiMinBid)} />
                    <Row label={t("headers.maxBid")} value={fmt(car.aiMaxBid)} />
                    <Row label={t("headers.purchaseFee")} value={fmt(car.aiPurchaseFee)} />
                    <Row label={t("headers.maxCost")} value={fmt((car.aiMaxBid ?? 0) + (car.aiPurchaseFee ?? 0))} />
                    <Row label={t("headers.targetPrice")} value={fmt(car.aiTargetPrice)} />
                    <Row label={t("headers.saleFee")} value={fmt(car.aiSaleFee)} />
                    <Row label={t("headers.netProceeds")} value={fmt(car.aiNetProceeds)} />
                    <Row
                        label={t("headers.expectedProfit")}
                        strong
                        value={<span style={{ color: profit >= 0 ? "var(--success-text)" : "var(--danger-text)" }}>{fmt(car.aiExpectedProfit)}</span>}
                    />
                    <Row label={t("headers.risk")} value={car.aiRiskLevel ? tRisk(car.aiRiskLevel as "low" | "medium" | "high") : null} />

                    {car.aiComment && (
                        <div style={{ marginTop: 12 }}>
                            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{t("headers.aiComment")}</div>
                            <div style={{ fontSize: 13, lineHeight: 1.55, color: "var(--text-muted)", whiteSpace: "pre-wrap" }}>{car.aiComment}</div>
                        </div>
                    )}
                </div>

                <div className="modal-footer" style={{ justifyContent: "space-between" }}>
                    <button className="btn btn-outline btn-sm" style={{ color: "var(--danger-text)" }} onClick={remove} disabled={removing}>
                        {removing ? t("deleting") : t("removeAnalysis")}
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={onClose}>
                        {tCommon("cancel")}
                    </button>
                </div>
            </div>
        </div>
    );
}
