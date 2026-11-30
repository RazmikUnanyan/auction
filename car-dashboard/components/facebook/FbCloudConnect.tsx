"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";

// "Connect Facebook" in the cloud browser, inside the app: a live window of the
// user's own Browserbase session on facebook.com/login. The user logs in there;
// once the page looks logged in (or they click "I've logged in") the server
// confirms it by cookie and marks the account connected.

type Status = { status: "running" | "done" | "failed"; liveViewUrl: string | null; url: string | null; looksLoggedIn: boolean; error: string | null };

const POLL_MS = 3000;

function finishRequest(taskId: string) {
    return fbApi<{ connected: boolean; message: string }>(`/account/cloud-connect?taskId=${encodeURIComponent(taskId)}`, { method: "PUT" });
}

export default function FbCloudConnect({ onClose, onConnected }: { onClose: () => void; onConnected: (message: string) => void }) {
    const t = useTranslations("facebook.cloudConnect");
    const [taskId, setTaskId] = useState<string | null>(null);
    const [liveViewUrl, setLiveViewUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [checking, setChecking] = useState(false);
    const [connectedMessage, setConnectedMessage] = useState<string | null>(null);
    const finishing = useRef(false);
    const started = useRef(false);

    // Start once per mount (StrictMode mounts twice in dev).
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        fbApi<{ taskId: string; liveViewUrl: string | null }>("/account/cloud-connect", { method: "POST" })
            .then((r) => {
                setTaskId(r.taskId);
                setLiveViewUrl(r.liveViewUrl);
            })
            .catch((e) => setError(e instanceof FbApiError ? e.message : t("startFailed")));
    }, [t]);

    async function finish() {
        if (!taskId || finishing.current) return;
        finishing.current = true;
        setChecking(true);
        try {
            const r = await finishRequest(taskId);
            if (r.connected) setConnectedMessage(r.message);
            else setNote(r.message);
        } catch (e) {
            setNote(e instanceof FbApiError ? e.message : t("checkFailed"));
        } finally {
            finishing.current = false;
            setChecking(false);
        }
    }

    // Poll: keep the live URL fresh (Facebook may open a new tab) and finish by
    // itself once the page has looked logged in on two polls in a row.
    useEffect(() => {
        if (!taskId) return;
        let streak = 0;
        let finishingAuto = false;
        const timer = setInterval(async () => {
            const s = await fbApi<Status>(`/account/cloud-connect?taskId=${encodeURIComponent(taskId)}`).catch(() => null);
            if (!s) return;
            if (s.status === "failed") {
                setError(s.error ?? t("sessionEnded"));
                clearInterval(timer);
                return;
            }
            if (s.liveViewUrl) setLiveViewUrl((prev) => (prev === s.liveViewUrl ? prev : s.liveViewUrl));
            streak = s.looksLoggedIn ? streak + 1 : 0;
            if (streak >= 2 && !finishingAuto) {
                finishingAuto = true;
                const r = await finishRequest(taskId).catch(() => null);
                finishingAuto = false;
                if (r?.connected) {
                    clearInterval(timer);
                    setConnectedMessage(r.message);
                }
            }
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [taskId, t]);

    useEffect(() => {
        if (connectedMessage !== null) onConnected(connectedMessage);
    }, [connectedMessage, onConnected]);

    function close() {
        if (taskId) void fbApi(`/account/cloud-connect?taskId=${encodeURIComponent(taskId)}`, { method: "DELETE" }).catch(() => undefined);
        onClose();
    }

    return (
        <div className="fbx-bot-modal" role="dialog" aria-modal="true" aria-label={t("title")}>
            <div className="fbx-bot-modal-inner">
                <div className="fbv-card-head">
                    <div className="fbv-card-title">
                        <strong>{t("title")}</strong>
                        <span>{error ? "" : liveViewUrl ? t("yourTurn") : t("opening")}</span>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                        {liveViewUrl && !error && (
                            <button type="button" className="btn btn-sm btn-primary" onClick={finish} disabled={checking}>
                                {checking ? <Loader2 size={14} className="fbx-spin" /> : <CheckCircle2 size={14} />} {t("done")}
                            </button>
                        )}
                        <button type="button" className="btn btn-sm btn-outline" onClick={close}>
                            <X size={14} /> {t("cancel")}
                        </button>
                    </div>
                </div>

                {error ? (
                    <p className="fbx-banner fbx-banner--danger">{error}</p>
                ) : liveViewUrl ? (
                    <>
                        <p className="fbx-muted fbx-small" style={{ margin: "0 0 8px" }}>{t("hint")}</p>
                        <iframe
                            title={t("title")}
                            src={liveViewUrl}
                            sandbox="allow-same-origin allow-scripts"
                            allow="clipboard-read; clipboard-write"
                            style={{ width: "100%", aspectRatio: "16 / 10", border: "1px solid var(--border, #e5e7eb)", borderRadius: 8, background: "#fff" }}
                        />
                    </>
                ) : (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 24 }} className="fbx-muted">
                        <Loader2 size={16} className="fbx-spin" /> {t("opening")}
                    </div>
                )}
                {note && <p className="fbx-banner fbx-banner--warn" style={{ marginTop: 8 }}>{note}</p>}
            </div>
        </div>
    );
}
