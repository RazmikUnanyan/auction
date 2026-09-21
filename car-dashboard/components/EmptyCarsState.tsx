"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Car, Puzzle } from "lucide-react";

// Пустое состояние дашборда: приветствие, три шага и большой скриншот лота с кнопкой
// "+ To Dashboard" в рамке окна браузера. Скриншот — public/dashboard-empty.png;
// пока его нет, рамка не показывается вовсе.
export default function EmptyCarsState() {
    const t = useTranslations("carTable");
    const steps = t.raw("emptySteps") as string[];
    const [shotOk, setShotOk] = useState(false);
    const imgRef = useRef<HTMLImageElement>(null);

    // Картинка могла загрузиться ещё до гидрации — onLoad тогда не сработает.
    useEffect(() => {
        const img = imgRef.current;
        if (img && img.complete && img.naturalWidth > 0) setShotOk(true);
    }, []);

    return (
        <div className="cars-empty-root">
            <div className="cars-empty-icon" aria-hidden="true">
                <Car size={30} strokeWidth={1.8} />
            </div>
            <h2 className="cars-empty-title">{t("emptyTitle")}</h2>
            <p className="cars-empty-text">{t("noCars")}</p>

            <ol className="cars-empty-steps">
                {steps.map((s, i) => (
                    <li key={i} className="cars-empty-step">
                        <span className="cars-empty-step-num">{i + 1}</span>
                        <span>{s}</span>
                    </li>
                ))}
            </ol>

            <div className="cars-empty-actions">
                <Link href="/extension" className="btn btn-primary" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Puzzle size={16} /> {t("emptyCta")}
                </Link>
                <div className="cars-empty-supported" aria-label={t("emptySupported")}>
                    <span className="badge badge-neutral">CarMax Auctions</span>
                    <span className="badge badge-neutral">ADESA</span>
                    <span className="badge badge-neutral cars-empty-soon">Manheim · {t("emptySoon")}</span>
                </div>
            </div>

            <figure className="cars-empty-shot" hidden={!shotOk}>
                <div className="cars-empty-shot-bar" aria-hidden="true">
                    <span /><span /><span />
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    ref={imgRef}
                    src="/dashboard-empty.png"
                    alt={t("emptyImageAlt")}
                    onLoad={() => setShotOk(true)}
                    onError={() => setShotOk(false)}
                />
            </figure>
        </div>
    );
}
