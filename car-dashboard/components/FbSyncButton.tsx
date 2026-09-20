"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";

type SyncResult = {
  ok: boolean;
  error?: string;
  inbox?: { matched?: number };
  listings?: { priceUpdates?: number; unmatchedListings?: string[] };
};

// Кнопка "Синхронизировать Facebook": просит расширение (через
// window.postMessage -> content-scripts/dashboard-bridge.js) в фоне прочитать
// входящие и цены объявлений, показывает итог и обновляет таблицу.
export default function FbSyncButton() {
  const t = useTranslations("fbSync");
  const tExt = useTranslations("extension");
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || !e.data) return;
      if (e.data.type === "CAR_DASHBOARD_EXTENSION_READY") setReady(true);
      if (e.data.type === "CAR_DASHBOARD_SYNC_FB_RESULT") {
        if (timeout.current) clearTimeout(timeout.current);
        const r = e.data as SyncResult;
        // Часть без цифр (timedOut/error) считаем "нет данных".
        const hasData = r.inbox?.matched !== undefined || r.listings?.priceUpdates !== undefined;
        setBusy(false);
        setMessage(
          r.ok && hasData
            ? t("done", { convs: r.inbox?.matched ?? 0, prices: r.listings?.priceUpdates ?? 0 })
            : t("failed") + (r.error ? ` (${r.error})` : "")
        );
        router.refresh();
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "CAR_DASHBOARD_PING" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, [router, t]);

  function sync() {
    setBusy(true);
    setMessage(null);
    window.postMessage({ type: "CAR_DASHBOARD_SYNC_FB" }, window.location.origin);
    // Запасной таймаут, если расширение так и не ответило.
    timeout.current = setTimeout(() => {
      setBusy(false);
      setMessage(t("failed"));
    }, 130000);
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {message && <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{message}</span>}
      {!ready && (
        <Link href="/extension" className="link" style={{ fontSize: 12.5, fontWeight: 600, color: "var(--danger-text)" }}>
          {tExt("needExtensionLink")}
        </Link>
      )}
      <button
        className="btn btn-outline"
        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        onClick={sync}
        disabled={!ready || busy}
        title={ready ? undefined : t("noExtension")}
      >
        <RefreshCw size={14} className={busy ? "spin" : undefined} /> {busy ? t("syncing") : t("button")}
      </button>
    </div>
  );
}
