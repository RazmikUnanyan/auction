"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, RefreshCw } from "lucide-react";
import type { CarWithParsed } from "@/lib/car";
import { buildHeaderLines } from "@/lib/description";

// Авто-генерирует car.description в том же формате, что и модалка
// "Опубликовать в Facebook" (заголовок "Год Марка Модель Комплектация -
// <статус title>" / "Price: $..." / "VIN: ..." / "... miles", затем
// AI-абзац по отчёту), но сразу для карточки машины на /cars/[id] — не
// только в момент публикации. Генерируется один раз автоматически при
// первой загрузке, если описания ещё нет; кнопка позволяет перегенерировать
// вручную (например, после того как обновились цена/анализ).
export default function CarDescriptionSection({ car: initialCar }: { car: CarWithParsed }) {
    const t = useTranslations("carDetail");
    const tFb = useTranslations("analysis.fbModal");
    const [car, setCar] = useState(initialCar);
    const [generating, setGenerating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const autoTriedRef = useRef(false);

    async function generate() {
        setGenerating(true);
        setError(null);
        try {
            const resp = await fetch(`/api/cars/${car.id}/fb-description`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({}),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || tFb("descriptionErrorFallback"));

            const header = buildHeaderLines(
                {
                    year: car.year ?? "",
                    make: car.make ?? "",
                    model: car.model ?? "",
                    trim: car.trim ?? "",
                    price: car.price ?? "",
                    vin: car.vin ?? "",
                    mileage: car.mileage ?? "",
                },
                car.aiTitleStatus
            ).join("\n");
            const description = [header, data.paragraph].filter(Boolean).join("\n\n");

            const patchResp = await fetch(`/api/cars/${car.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ description }),
            });
            if (!patchResp.ok) throw new Error("HTTP " + patchResp.status);
            setCar((prev) => ({ ...prev, description }));
        } catch (e) {
            setError(e instanceof Error ? e.message : tFb("descriptionErrorFallback"));
        } finally {
            setGenerating(false);
        }
    }

    useEffect(() => {
        if (!car.description && !autoTriedRef.current) {
            autoTriedRef.current = true;
            generate();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!car.description && !generating && !error) return null;

    return (
        <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 24, marginBottom: 8 }}>
                <h3 style={{ fontSize: 16, margin: 0 }}>{t("descriptionHeading")}</h3>
                <button
                    className="btn btn-outline btn-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    onClick={generate}
                    disabled={generating}
                >
                    {generating ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                    {generating ? tFb("generating") : tFb("regenerate")}
                </button>
            </div>
            {error && <p style={{ color: "var(--danger-text)", fontSize: 13 }}>{error}</p>}
            {car.description && <p style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{car.description}</p>}
        </>
    );
}
