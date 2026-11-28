"use client";

import { useTranslations } from "next-intl";
import type { FbCarStatus } from "@/lib/facebook/constants";

export default function CarStatusBadge({ status }: { status: FbCarStatus }) {
    const t = useTranslations("facebook.carStatus");
    return <span className={`fbm-status fbm-status--${status}`}>{t(status)}</span>;
}

export function carTitle(car: { year: number | null; make: string | null; model: string | null; trim?: string | null }, withTrim = false): string {
    return [car.year, car.make, car.model, withTrim ? car.trim : null].filter(Boolean).join(" ") || "Untitled car";
}
