"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { useRouter } from "@/i18n/navigation";

type SyncStatus = {
  ok: boolean | null; // null — синхронизация ещё идёт
  error?: string;
  inbox?: { matched?: number };
  listings?: { matchedListings?: number; priceUpdates?: number; unmatchedListings?: string[] };
};

const POLL_INTERVAL_MS = 4000;
// Запасной предел на стороне дашборда — сама синхронизация в расширении
// заканчивается самостоятельно максимум за ~2 минуты (см. background.js),
// это просто подстраховка на случай, если статус так и не пришёл ни разу.
const MAX_WAIT_MS = 150000;

// Кнопка "Синхронизировать с Facebook": просит расширение (через
// window.postMessage -> content-scripts/dashboard-bridge.js) запустить
// синхронизацию в фоне и опрашивает статус, пока она не завершится.
//
// Раньше дашборд ждал единственный ответ на один запрос до 2 минут через
// открытый канал chrome.runtime.sendMessage — если service worker расширения
// перезапускался посреди синхронизации (Chrome MV3 может убить его и через
// keep-alive), ответ терялся навсегда и кнопка "зависала" молча. Теперь
// запрос на старт синхронизации отвечает мгновенно, а прогресс дашборд
// узнаёт короткими опросами (CAR_DASHBOARD_SYNC_FB_STATUS) — каждый из них
// переживает перезапуск воркера, потому что не зависит от того, жив ли он
// был секунду назад.
// onMessage — если передан, итог синхронизации показывает родитель (шапка
// дашборда, DashboardHeader), а не сама кнопка.
export default function FbSyncButton({ onMessage }: { onMessage?: (message: string | null) => void } = {}) {
  const t = useTranslations("fbSync");
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const giveUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function stopPolling() {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
    if (giveUpTimer.current) {
      clearTimeout(giveUpTimer.current);
      giveUpTimer.current = null;
    }
  }

  useEffect(() => {
    // Показывает окончательный результат синхронизации — общий для нового
    // протокола (CAR_DASHBOARD_SYNC_FB_STATUS_RESULT) и старого расширения,
    // которое присылает готовый итог прямо в CAR_DASHBOARD_SYNC_FB_RESULT
    // (см. ветку ниже про совместимость).
    function finishWithResult(r: SyncStatus) {
      stopPolling();
      // Часть без цифр (timedOut/error) считаем "нет данных".
      const hasData = r.inbox?.matched !== undefined || r.listings?.priceUpdates !== undefined;
      setBusy(false);
      setMessage(
        r.ok && hasData
          ? t("done", { listings: r.listings?.matchedListings ?? 0, prices: r.listings?.priceUpdates ?? 0 })
          : t("failed") + (r.error ? ` (${r.error})` : "")
      );
      router.refresh();
    }

    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || !e.data) return;

      if (e.data.type === "CAR_DASHBOARD_EXTENSION_READY") setReady(true);

      if (e.data.type === "CAR_DASHBOARD_SYNC_FB_RESULT") {
        if (!e.data.ok) {
          setBusy(false);
          setMessage(t("failed") + (e.data.error ? ` (${e.data.error})` : ""));
          return;
        }
        // Расширение v0.16.5+ отвечает на этот запрос сразу же — это не
        // итог, а подтверждение старта (started: true), дальше опрашиваем
        // статус. У расширений старее (ещё не обновились через Chrome Web
        // Store) этот же ответ приходит один раз, но уже с готовым итогом
        // (started нет) — тогда просто показываем его, без опроса.
        if (e.data.started) {
          window.postMessage({ type: "CAR_DASHBOARD_SYNC_FB_STATUS" }, window.location.origin);
          pollTimer.current = setInterval(() => {
            window.postMessage({ type: "CAR_DASHBOARD_SYNC_FB_STATUS" }, window.location.origin);
          }, POLL_INTERVAL_MS);
          giveUpTimer.current = setTimeout(() => {
            stopPolling();
            setBusy(false);
            setMessage(t("failed"));
          }, MAX_WAIT_MS);
        } else {
          finishWithResult(e.data as SyncStatus);
        }
      }

      if (e.data.type === "CAR_DASHBOARD_SYNC_FB_STATUS_RESULT") {
        const r = e.data as SyncStatus;
        if (r.ok === null) return; // всё ещё идёт, ждём следующего опроса
        finishWithResult(r);
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "CAR_DASHBOARD_PING" }, window.location.origin);
    return () => {
      window.removeEventListener("message", onMessage);
      stopPolling();
    };
  }, [router, t]);

  useEffect(() => {
    onMessage?.(message);
  }, [message, onMessage]);

  function sync() {
    setBusy(true);
    setMessage(null);
    window.postMessage({ type: "CAR_DASHBOARD_SYNC_FB" }, window.location.origin);
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {message && !onMessage && <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{message}</span>}
      <button
        className="inv-sync"
        onClick={sync}
        disabled={!ready || busy}
        title={ready ? undefined : t("noExtension")}
      >
        <RefreshCw size={14} className={busy ? "spin" : undefined} /> {busy ? t("syncing") : t("button")}
      </button>
    </div>
  );
}
