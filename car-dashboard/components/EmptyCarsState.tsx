"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Car, Puzzle } from "lucide-react";

// Пустое состояние дашборда: приветствие, три шага и большой скриншот страницы машины с кнопкой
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
            <ol className="cars-empty-steps">
                {steps.map((s, i) => (
                    <li key={i} className="cars-empty-step">
                        <span className="cars-empty-step-num">{i + 1}</span>
                        <span>{s}</span>
                    </li>
                ))}
            </ol>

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
