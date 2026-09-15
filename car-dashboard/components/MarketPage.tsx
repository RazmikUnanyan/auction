"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Comp } from "@/lib/flipper-comps";
import MarketInsights from "@/components/MarketInsights";

// "Пресет" здесь пока просто заглушка на будущее (например, разные срезы
// рынка под разные стратегии) — ни на что в приложении не влияет и с
// ИИ-анализом на странице /analysis не связан.
type Preset = "flipper" | "dealer";

export default function MarketPage({ comps }: { comps: Comp[] }) {
    const t = useTranslations("market");
    const [preset, setPreset] = useState<Preset>("flipper");

    return (
        <div>
            <div className="card" style={{ padding: 16, marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <label style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("presetLabel")}</label>
                    <select
                        value={preset}
                        onChange={(e) => setPreset(e.target.value as Preset)}
                        className="select"
                        style={{ minWidth: 160 }}
                    >
                        <option value="flipper">{t("presetFlipper")}</option>
                        <option value="dealer">{t("presetDealer")}</option>
                    </select>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        {t("presetStubNote")}
                    </span>
                </div>
            </div>

            <MarketInsights comps={comps} />
        </div>
    );
}
