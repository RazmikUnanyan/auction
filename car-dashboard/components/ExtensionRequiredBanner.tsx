"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Download } from "lucide-react";
import { pingExtension } from "@/lib/extension-bridge";
import { EXTENSION_STORE_URL } from "@/lib/extension-store";

// Явный баннер на дашборде, если расширение не обнаружено — без него дашборд
// не наполняется машинами и не читает Facebook (см. ExtensionPairing для
// автоподключения, ExtensionStatus для полного статуса на /extension).
// null, пока идёт проверка, и ничего не рендерим, если расширение есть —
// чтобы не мигать баннером тем, у кого оно уже стоит.
export default function ExtensionRequiredBanner() {
    const t = useTranslations("extension");
    const [detected, setDetected] = useState<boolean | null>(null);

    useEffect(() => {
        let cancelled = false;
        pingExtension(3000).then((found) => {
            if (!cancelled) setDetected(found);
        });
        return () => { cancelled = true; };
    }, []);

    if (detected !== false) return null;

    return (
        <div
            role="alert"
            style={{
                display: "flex",
                gap: 14,
                alignItems: "center",
                flexWrap: "wrap",
                margin: "0 0 16px",
                padding: "16px 20px",
                borderRadius: 12,
                background: "var(--danger-bg)",
                color: "var(--danger-text)",
                border: "1px solid var(--danger-text)",
            }}
        >
            <AlertTriangle size={24} style={{ flexShrink: 0 }} />
            <div style={{ flex: "1 1 320px" }}>
                <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 4 }}>{t("warningTitle")}</div>
                <div style={{ fontSize: 14, lineHeight: 1.5 }}>{t("warningText")}</div>
            </div>
            <a
                href={EXTENSION_STORE_URL}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary"
                style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}
            >
                <Download size={16} /> {t("storeBtn")}
            </a>
        </div>
    );
}
