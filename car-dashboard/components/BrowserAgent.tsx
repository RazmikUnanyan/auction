"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Bot, Hand, Loader2, Play } from "lucide-react";

type Status = "running" | "done" | "failed";
type TaskState = {
    taskId: string;
    status: Status;
    liveViewUrl: string | null;
    result: unknown;
    error: string | null;
};

const POLL_MS = 3000;

export default function BrowserAgent() {
    const t = useTranslations("browserAgent");
    const [task, setTask] = useState("");
    const [proxies, setProxies] = useState(false);
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<string | null>(null);
    const [state, setState] = useState<TaskState | null>(null);
    const [mode, setMode] = useState<"agent" | "me">("agent");
    const frameRef = useRef<HTMLIFrameElement>(null);

    const taskId = state?.taskId ?? null;
    const running = state?.status === "running";

    // Poll the task while it runs; keep the last live URL if a poll has none.
    useEffect(() => {
        if (!taskId || !running) return;
        const timer = setInterval(async () => {
            const res = await fetch(`/api/browser-task?taskId=${encodeURIComponent(taskId)}`, { cache: "no-store" }).catch(() => null);
            if (!res?.ok) return;
            const j = (await res.json()) as TaskState;
            setState((prev) => {
                if (!prev || prev.taskId !== taskId) return prev;
                // Browserbase returns a new live URL on every call: keep the first
                // one, a new iframe src would reload the view every poll.
                const liveViewUrl = j.status === "running" ? prev.liveViewUrl ?? j.liveViewUrl : null;
                return { ...j, liveViewUrl };
            });
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [taskId, running]);

    useEffect(() => {
        if (mode === "me") frameRef.current?.focus();
    }, [mode]);

    async function start() {
        setStarting(true);
        setStartError(null);
        setMode("agent");
        try {
            const res = await fetch("/api/browser-task", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ task: task.trim(), proxies }),
            });
            const j = (await res.json().catch(() => ({}))) as { taskId?: string; liveViewUrl?: string | null; error?: string };
            if (!res.ok || !j.taskId) {
                setStartError(j.error ?? t("startFailed"));
                return;
            }
            setState({ taskId: j.taskId, status: "running", liveViewUrl: j.liveViewUrl ?? null, result: null, error: null });
        } catch {
            setStartError(t("startFailed"));
        } finally {
            setStarting(false);
        }
    }

    const statusText = running ? t("statusRunning") : state?.status === "done" ? t("statusDone") : t("statusFailed");

    return (
        <>
            <div className="card" style={{ padding: 16, marginBottom: 16 }}>
                <label htmlFor="ba-task" style={{ display: "block", fontWeight: 600, marginBottom: 6 }}>
                    {t("taskLabel")}
                </label>
                <textarea
                    id="ba-task"
                    className="input"
                    rows={3}
                    style={{ width: "100%", resize: "vertical" }}
                    placeholder={t("taskPlaceholder")}
                    value={task}
                    onChange={(e) => setTask(e.target.value)}
                    disabled={running || starting}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 10, flexWrap: "wrap" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5 }}>
                        <input type="checkbox" checked={proxies} onChange={(e) => setProxies(e.target.checked)} disabled={running || starting} />
                        {t("proxies")}
                    </label>
                    <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{t("proxiesHint")}</span>
                    <button
                        type="button"
                        className="btn btn-primary"
                        style={{ marginLeft: "auto" }}
                        onClick={start}
                        disabled={running || starting || task.trim().length < 3}
                    >
                        {starting ? <Loader2 size={16} className="spin" /> : <Play size={16} />} {starting ? t("starting") : t("start")}
                    </button>
                </div>
                {startError && <p style={{ color: "var(--danger-text, #b42318)", fontSize: 13.5, margin: "10px 0 0" }}>{startError}</p>}
            </div>

            {state && (
                <div className="card" style={{ padding: 16 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                        <strong>{statusText}</strong>
                        {running && (
                            <div role="group" aria-label={t("modeLabel")} style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
                                <button
                                    type="button"
                                    className={"btn btn-sm " + (mode === "agent" ? "btn-primary" : "btn-outline")}
                                    onClick={() => setMode("agent")}
                                    aria-pressed={mode === "agent"}
                                >
                                    <Bot size={14} /> {t("modeAgent")}
                                </button>
                                <button
                                    type="button"
                                    className={"btn btn-sm " + (mode === "me" ? "btn-primary" : "btn-outline")}
                                    onClick={() => setMode("me")}
                                    aria-pressed={mode === "me"}
                                >
                                    <Hand size={14} /> {t("modeMe")}
                                </button>
                            </div>
                        )}
                    </div>

                    {running && (
                        <>
                            <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 8px" }}>{mode === "me" ? t("modeMeHint") : t("modeAgentHint")}</p>
                            {state.liveViewUrl ? (
                                <iframe
                                    ref={frameRef}
                                    title={t("liveTitle")}
                                    src={state.liveViewUrl}
                                    sandbox="allow-same-origin allow-scripts"
                                    allow="clipboard-read; clipboard-write"
                                    tabIndex={mode === "me" ? 0 : -1}
                                    style={{
                                        width: "100%",
                                        aspectRatio: "16 / 10",
                                        border: mode === "me" ? "2px solid var(--primary, #6d28d9)" : "1px solid var(--border, #e5e7eb)",
                                        borderRadius: 8,
                                        pointerEvents: mode === "me" ? "auto" : "none",
                                    }}
                                />
                            ) : (
                                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-muted)" }}>
                                    <Loader2 size={16} className="spin" /> {t("liveLoading")}
                                </div>
                            )}
                        </>
                    )}

                    {state.status === "done" && (
                        <pre
                            style={{
                                whiteSpace: "pre-wrap",
                                wordBreak: "break-word",
                                fontSize: 13,
                                background: "var(--neutral-bg, #f6f7f9)",
                                padding: 12,
                                borderRadius: 8,
                                margin: 0,
                            }}
                        >
                            {JSON.stringify(state.result, null, 2)}
                        </pre>
                    )}
                    {state.status === "failed" && <p style={{ color: "var(--danger-text, #b42318)", margin: 0 }}>{state.error ?? t("failedGeneric")}</p>}
                </div>
            )}
        </>
    );
}
