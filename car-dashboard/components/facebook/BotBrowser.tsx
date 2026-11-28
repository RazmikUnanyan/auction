"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from "react";
import { useTranslations } from "next-intl";
import { Expand, Keyboard, MonitorOff, MousePointerClick, PauseCircle, PlayCircle, Shrink } from "lucide-react";

// The bot's browser, streamed from the worker into the app. Clicks and typing
// are forwarded only while the worker marks the page interactive (logging in or
// resolving a Facebook check); otherwise it is a read-only view of what the bot does.

type LiveState = { active: boolean; interactive: boolean; label: string | null; url: string | null };
type Frame = { data: string; width: number; height: number };
type Conn = "connecting" | "online" | "offline";

const SPECIAL_KEYS = new Set(["Enter", "Backspace", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete", "Home", "End"]);

async function sendInput(body: unknown): Promise<string | null> {
    try {
        const res = await fetch("/api/facebook/live/input", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (res.ok) return null;
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        return j.error ?? "Input was not accepted.";
    } catch {
        return "Input was not accepted.";
    }
}

export default function BotBrowser({
    statusText,
    nextText,
    paused,
    onTogglePause,
    children,
}: {
    statusText: string | null;
    nextText: string | null;
    // null: no Pause button (Facebook not connected)
    paused: boolean | null;
    onTogglePause: () => void;
    children?: React.ReactNode;
}) {
    const t = useTranslations("facebook.bot");
    const [conn, setConn] = useState<Conn>("connecting");
    const [state, setState] = useState<LiveState>({ active: false, interactive: false, label: null, url: null });
    const [frame, setFrame] = useState<Frame | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [focused, setFocused] = useState(false);
    const [inputError, setInputError] = useState<string | null>(null);
    const screenRef = useRef<HTMLDivElement>(null);
    const textBuf = useRef("");
    const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const wheelAcc = useRef(0);
    const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // One EventSource for the lifetime of the panel; reconnects after the worker restarts.
    useEffect(() => {
        let es: EventSource | null = null;
        let retry: ReturnType<typeof setTimeout> | null = null;
        let closed = false;
        const open = () => {
            es = new EventSource("/api/facebook/live");
            es.addEventListener("state", (e) => {
                setConn("online");
                const s = JSON.parse((e as MessageEvent).data) as LiveState;
                setState(s);
                if (!s.active) setFrame(null);
            });
            es.addEventListener("frame", (e) => {
                setConn("online");
                setFrame(JSON.parse((e as MessageEvent).data) as Frame);
            });
            const offline = () => {
                setConn("offline");
                setFrame(null);
                es?.close();
                if (!closed) retry = setTimeout(open, 5000);
            };
            es.addEventListener("offline", offline);
            es.onerror = offline;
        };
        open();
        return () => {
            closed = true;
            es?.close();
            if (retry) clearTimeout(retry);
        };
    }, []);

    useEffect(() => {
        if (!expanded) return;
        const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && !state.interactive && setExpanded(false);
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [expanded, state.interactive]);

    const interactive = conn === "online" && state.active && state.interactive;
    // Open the large view by itself when it's the user's turn (log in / resolve a check).
    const [wasInteractive, setWasInteractive] = useState(false);
    if (interactive !== wasInteractive) {
        setWasInteractive(interactive);
        if (interactive && frame) setExpanded(true);
        if (!interactive) setExpanded(false);
    }

    function toPage(e: MouseEvent<HTMLElement>): { x: number; y: number } | null {
        const img = screenRef.current?.querySelector("img");
        if (!img || !frame) return null;
        const r = img.getBoundingClientRect();
        return { x: ((e.clientX - r.left) / r.width) * frame.width, y: ((e.clientY - r.top) / r.height) * frame.height };
    }

    async function report(err: string | null) {
        setInputError(err);
        if (err) setTimeout(() => setInputError(null), 4000);
    }

    function onClick(e: MouseEvent<HTMLDivElement>) {
        screenRef.current?.focus();
        if (!interactive) return;
        const p = toPage(e);
        if (p) void sendInput({ type: "click", x: Math.round(p.x), y: Math.round(p.y) }).then(report);
    }

    function onWheel(e: WheelEvent<HTMLDivElement>) {
        if (!interactive) return;
        wheelAcc.current += e.deltaY;
        if (wheelTimer.current) return;
        wheelTimer.current = setTimeout(() => {
            const dy = Math.max(-5000, Math.min(5000, Math.round(wheelAcc.current)));
            wheelAcc.current = 0;
            wheelTimer.current = null;
            if (dy) void sendInput({ type: "wheel", dy });
        }, 120);
    }

    function flushText() {
        const text = textBuf.current;
        textBuf.current = "";
        flushTimer.current = null;
        if (text) void sendInput({ type: "text", text }).then(report);
    }

    function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        if (!interactive || e.ctrlKey || e.metaKey || e.altKey) return;
        if (SPECIAL_KEYS.has(e.key)) {
            e.preventDefault();
            if (flushTimer.current) clearTimeout(flushTimer.current);
            flushText();
            void sendInput({ type: "key", key: e.key }).then(report);
        } else if (e.key.length === 1) {
            e.preventDefault();
            textBuf.current += e.key;
            if (flushTimer.current) clearTimeout(flushTimer.current);
            flushTimer.current = setTimeout(flushText, 60);
        }
    }

    function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
        if (!interactive) return;
        e.preventDefault();
        const text = e.clipboardData.getData("text").slice(0, 500);
        if (text) void sendInput({ type: "text", text }).then(report);
    }

    const dot = conn === "offline" ? "off" : state.active ? (interactive ? "you" : "busy") : paused ? "paused" : "idle";
    const label = conn === "offline" ? t("offline") : !state.active ? (paused ? t("paused") : t("idle")) : interactive ? t("yourTurn") : t("working");

    const screen = (
        <div
            ref={screenRef}
            className={"fbm-bot-screen" + (interactive ? " is-interactive" : "") + (focused ? " is-focused" : "")}
            tabIndex={interactive ? 0 : -1}
            onClick={onClick}
            onWheel={onWheel}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            role={interactive ? "application" : "img"}
            aria-label={t("screenLabel")}
        >
            {frame ? (
                // eslint-disable-next-line @next/next/no-img-element -- live JPEG frames from the worker
                <img src={`data:image/jpeg;base64,${frame.data}`} alt="" draggable={false} />
            ) : (
                <div className="fbm-bot-empty">
                    <MonitorOff size={26} />
                    <span>{conn === "offline" ? t("offlineHint") : t("idleHint")}</span>
                    {conn === "offline" && <code>npm run worker</code>}
                </div>
            )}
            {interactive && !focused && frame && (
                <div className="fbm-bot-overlay">
                    <MousePointerClick size={18} /> {t("clickToType")}
                </div>
            )}
        </div>
    );

    return (
        <section className="fbv-card fbv-botcard" aria-labelledby="fbm-bot-title">
            <div className="fbv-card-head">
                <div className="fbv-card-title">
                    <span className={`fbv-dot fbv-dot--${dot}`} aria-hidden />
                    <strong id="fbm-bot-title">{t("title")}</strong>
                    <span>{label}</span>
                </div>
                <div className="fbv-inline">
                    <button type="button" className="btn btn-sm btn-outline fbv-only-compact" onClick={() => setExpanded(true)}>
                        <Expand size={14} /> {t("viewLive")}
                    </button>
                    {frame && (
                        <button type="button" className="btn btn-sm btn-ghost btn-icon-sm fbv-hide-compact" onClick={() => setExpanded(true)} aria-label={t("expand")} title={t("expand")}>
                            <Expand size={15} />
                        </button>
                    )}
                    {paused !== null && (
                        <button type="button" className="btn btn-sm btn-outline" onClick={onTogglePause}>
                            {paused ? <><PlayCircle size={14} /> {t("resume")}</> : <><PauseCircle size={14} /> {t("pause")}</>}
                        </button>
                    )}
                </div>
            </div>
            {!expanded && screen}
            {interactive && (
                <p className="fbm-bot-hint fbm-xs"><Keyboard size={13} /> {t("interactiveHint")}</p>
            )}
            {inputError && <p className="fbm-error fbm-xs">{inputError}</p>}
            {children}
            <dl className="fbv-kv">
                <div><dt>{t("now")}</dt><dd>{state.active && statusText ? statusText : t("nothingRunning")}</dd></div>
                <div><dt>{t("next")}</dt><dd>{nextText ?? t("nothingNext")}</dd></div>
                {state.url && <div><dt>{t("page")}</dt><dd className="fbm-mono" title={state.url}>{state.url.replace(/^https:\/\/(www\.)?/, "")}</dd></div>}
            </dl>

            {expanded && (
                <div className="fbm-bot-modal" role="dialog" aria-modal="true" aria-label={t("title")} onMouseDown={(e) => e.target === e.currentTarget && setExpanded(false)}>
                    <div className="fbm-bot-modal-inner">
                        <div className="fbv-card-head">
                            <div className="fbv-card-title">
                                <span className={`fbv-dot fbv-dot--${dot}`} aria-hidden />
                                <strong>{t("title")}</strong>
                                <span>{statusText ?? label}</span>
                            </div>
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setExpanded(false)}><Shrink size={15} /> {t("collapse")}</button>
                        </div>
                        {screen}
                        {interactive && <p className="fbm-bot-hint fbm-xs"><Keyboard size={13} /> {t("interactiveHint")}</p>}
                    </div>
                </div>
            )}
        </section>
    );
}
