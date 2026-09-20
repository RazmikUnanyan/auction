"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, CheckCircle2, Copy, XCircle } from "lucide-react";
import { Link } from "@/i18n/navigation";

// Статус настройки на странице /extension: видит ли страница расширение
// (window.postMessage -> content-scripts/dashboard-bridge.js), создан ли
// API-ключ, и адрес дашборда, который нужно вставить в настройки расширения.
export default function ExtensionStatus({ hasKey }: { hasKey: boolean }) {
  const t = useTranslations("extension");
  const [detected, setDetected] = useState<boolean | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === "CAR_DASHBOARD_EXTENSION_READY") setDetected(true);
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "CAR_DASHBOARD_PING" }, window.location.origin);
    // Отклик приходит почти мгновенно; если его нет — расширения нет.
    const timer = setTimeout(() => setDetected((d) => d ?? false), 1500);
    const raf = requestAnimationFrame(() => setOrigin(window.location.origin));
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* буфер обмена недоступен — адрес можно выделить и скопировать вручную */
    }
  }

  const row = (ok: boolean | null, text: string, extra?: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 0" }}>
      {ok === null ? (
        <span style={{ width: 20, height: 20, flexShrink: 0 }} />
      ) : ok ? (
        <CheckCircle2 size={20} style={{ color: "var(--success-text)", flexShrink: 0 }} />
      ) : (
        <XCircle size={20} style={{ color: "var(--danger-text)", flexShrink: 0 }} />
      )}
      <div style={{ fontSize: 14 }}>
        <b>{text}</b>
        {extra}
      </div>
    </div>
  );

  return (
    <div className="card" style={{ padding: 20 }}>
      <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>{t("statusTitle")}</h2>

      {detected === null && row(null, "…")}
      {detected === true && row(true, t("detected"))}
      {detected === false && row(false, t("notDetected"), <div style={{ color: "var(--text-muted)", fontWeight: 400, marginTop: 4 }}>{t("notDetectedHint")}</div>)}

      {row(
        hasKey,
        hasKey ? t("keyOk") : t("keyMissing"),
        !hasKey && (
          <div style={{ marginTop: 4 }}>
            <Link href="/settings" className="link">{t("keyLink")}</Link>
          </div>
        )
      )}

      <div style={{ borderTop: "1px solid var(--border)", marginTop: 8, paddingTop: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{t("addressLabel")}</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <code className="mono" style={{ padding: "6px 10px", background: "var(--neutral-bg)", borderRadius: 8, fontSize: 13, wordBreak: "break-all" }}>{origin || "…"}</code>
          <button className="btn btn-outline btn-sm" onClick={copy} disabled={!origin} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t("copied") : t("copy")}
          </button>
        </div>
      </div>
    </div>
  );
}
