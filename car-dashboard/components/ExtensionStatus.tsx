"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Download, Loader2, XCircle } from "lucide-react";
import { checkPairing, pairExtension, pingExtension } from "@/lib/extension-bridge";
import { EXTENSION_STORE_URL } from "@/lib/extension-store";

// Статус настройки на странице /extension: видит ли страница расширение и
// подключено ли оно к этому аккаунту. Подключение происходит само при открытии
// дашборда (см. ExtensionPairing) — кнопка "Подключить заново" нужна на случай сбоя.
export default function ExtensionStatus({ email }: { email: string }) {
  const t = useTranslations("extension");
  const [detected, setDetected] = useState<boolean | null>(null);
  const [paired, setPaired] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const found = await pingExtension(3000);
    setDetected(found);
    if (!found) { setPaired(false); return; }
    setPaired((await checkPairing(email)) === "paired");
  }, [email]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const found = await pingExtension(3000);
      if (cancelled) return;
      setDetected(found);
      if (!found) { setPaired(false); return; }
      const state = await checkPairing(email);
      if (!cancelled) setPaired(state === "paired");
    })();
    return () => { cancelled = true; };
  }, [email]);

  async function reconnect() {
    setBusy(true);
    await pairExtension();
    await refresh();
    setBusy(false);
  }

  const row = (ok: boolean | null, text: string, extra?: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 0" }}>
      {ok === null ? (
        <Loader2 size={20} className="spin" style={{ flexShrink: 0, color: "var(--text-muted)" }} />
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

      {detected === null
        ? row(null, "…")
        : detected
          ? row(true, t("detected"))
          : row(
              false,
              t("notDetected"),
              <div style={{ marginTop: 6 }}>
                <div style={{ color: "var(--text-muted)", fontWeight: 400, marginBottom: 8 }}>{t("notDetectedHint")}</div>
                <a
                  href={EXTENSION_STORE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary btn-sm"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Download size={14} /> {t("storeBtn")}
                </a>
              </div>
            )}

      {detected && (paired === null
        ? row(null, "…")
        : paired
          ? row(true, t("connected"))
          : row(
              false,
              t("notConnected"),
              <div style={{ marginTop: 6 }}>
                <button className="btn btn-primary btn-sm" onClick={reconnect} disabled={busy}>
                  {busy ? t("connecting") : t("connectAgain")}
                </button>
              </div>
            ))}
    </div>
  );
}
