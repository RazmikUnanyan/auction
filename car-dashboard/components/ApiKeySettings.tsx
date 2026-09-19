"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, KeyRound, Loader2 } from "lucide-react";

export default function ApiKeySettings({ hasKey: initialHasKey }: { hasKey: boolean }) {
    const t = useTranslations("settings.apiKey");
    const [hasKey, setHasKey] = useState(initialHasKey);
    const [newKey, setNewKey] = useState<string | null>(null);
    const [generating, setGenerating] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function generate() {
        setGenerating(true);
        setError(null);
        setCopied(false);
        try {
            const resp = await fetch("/api/settings/api-key", { method: "POST" });
            if (!resp.ok) throw new Error("HTTP " + resp.status);
            const data = await resp.json();
            setNewKey(data.apiKey);
            setHasKey(true);
        } catch {
            setError(t("errorFallback"));
        } finally {
            setGenerating(false);
        }
    }

    async function copy() {
        if (!newKey) return;
        try {
            await navigator.clipboard.writeText(newKey);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // буфер обмена недоступен (например, http без разрешения) — молча игнорируем,
            // ключ всё равно виден в поле ниже и его можно скопировать руками
        }
    }

    return (
        <div className="card" style={{ padding: 20, maxWidth: 560 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <KeyRound size={17} />
                <h3 style={{ fontSize: 16, margin: 0 }}>{t("title")}</h3>
            </div>
            <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 14 }}>{t("hint")}</p>

            {hasKey && !newKey && (
                <p style={{ fontSize: 13, marginBottom: 14 }}>{t("hasKey")}</p>
            )}

            {newKey && (
                <div style={{ marginBottom: 14 }}>
                    <p style={{ fontSize: 13, color: "var(--danger-text)", marginBottom: 8 }}>{t("shownOnce")}</p>
                    <div style={{ display: "flex", gap: 8 }}>
                        <input className="input mono" readOnly value={newKey} style={{ flex: 1 }} onFocus={(e) => e.target.select()} />
                        <button type="button" className="btn btn-outline" onClick={copy} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            {copied ? <Check size={14} /> : <Copy size={14} />}
                            {copied ? t("copied") : t("copy")}
                        </button>
                    </div>
                </div>
            )}

            {error && <p style={{ color: "var(--danger-text)", fontSize: 13, marginBottom: 10 }}>{error}</p>}

            <button type="button" className="btn btn-primary" onClick={generate} disabled={generating} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {generating && <Loader2 size={14} className="spin" />}
                {hasKey ? t("regenerate") : t("generate")}
            </button>
        </div>
    );
}
