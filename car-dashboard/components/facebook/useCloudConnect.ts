"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fbApi, FbApiError } from "@/lib/facebook/client/api";

// "Connect Facebook" in the cloud browser: the user's own Browserbase session
// on facebook.com/login, shown live in the bot panel (<BotBrowser>). The user
// logs in there; once the page looks logged in on two polls in a row (or they
// click "I've logged in") the server confirms it by cookie and marks the
// account connected.

type Status = { status: "running" | "done" | "failed"; liveViewUrl: string | null; pageId: string | null; looksLoggedIn: boolean; error: string | null };
type Finish = { connected: boolean; message: string };

const POLL_MS = 3000;
const path = (taskId: string) => `/account/cloud-connect?taskId=${encodeURIComponent(taskId)}`;

export type CloudConnect = {
    active: boolean;
    starting: boolean;
    liveViewUrl: string | null;
    checking: boolean;
    note: string | null;
    error: string | null;
    start: () => void;
    finish: () => void;
    cancel: () => void;
};

export function useCloudConnect(onConnected: (message: string) => void, messages: { startFailed: string; checkFailed: string; sessionEnded: string }): CloudConnect {
    const [taskId, setTaskId] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);
    // Only swapped when the tab changes: the live URL is new on every poll and
    // a new src would reload the iframe each time.
    const [live, setLive] = useState<{ url: string; pageId: string | null } | null>(null);
    const [checking, setChecking] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const msgRef = useRef(messages);
    const onConnectedRef = useRef(onConnected);
    useEffect(() => {
        msgRef.current = messages;
        onConnectedRef.current = onConnected;
    });

    const complete = useCallback((message: string) => {
        setTaskId(null);
        setLive(null);
        setNote(null);
        onConnectedRef.current(message);
    }, []);

    const showLive = useCallback((url: string | null, pageId: string | null) => {
        if (!url) return;
        setLive((prev) => (prev && prev.pageId === pageId ? prev : { url, pageId }));
    }, []);

    const start = useCallback(async () => {
        setStarting(true);
        setError(null);
        setNote(null);
        setLive(null);
        try {
            const r = await fbApi<{ taskId: string; liveViewUrl: string | null; pageId: string | null }>("/account/cloud-connect", { method: "POST" });
            setTaskId(r.taskId);
            showLive(r.liveViewUrl, r.pageId);
        } catch (e) {
            setError(e instanceof FbApiError ? e.message : msgRef.current.startFailed);
        } finally {
            setStarting(false);
        }
    }, [showLive]);

    const finish = useCallback(async () => {
        if (!taskId) return;
        setChecking(true);
        try {
            const r = await fbApi<Finish>(path(taskId), { method: "PUT" });
            if (r.connected) complete(r.message);
            else setNote(r.message);
        } catch (e) {
            setNote(e instanceof FbApiError ? e.message : msgRef.current.checkFailed);
        } finally {
            setChecking(false);
        }
    }, [taskId, complete]);

    const cancel = useCallback(() => {
        if (taskId) void fbApi(path(taskId), { method: "DELETE" }).catch(() => undefined);
        setTaskId(null);
        setLive(null);
        setNote(null);
        setError(null);
    }, [taskId]);

    useEffect(() => {
        if (!taskId) return;
        let streak = 0;
        let busy = false;
        const timer = setInterval(async () => {
            if (busy) return;
            busy = true;
            try {
                const s = await fbApi<Status>(path(taskId)).catch(() => null);
                if (!s) return;
                if (s.status !== "running") {
                    clearInterval(timer);
                    if (s.status === "failed") {
                        setError(s.error ?? msgRef.current.sessionEnded);
                        setLive(null);
                    }
                    return;
                }
                showLive(s.liveViewUrl, s.pageId);
                streak = s.looksLoggedIn ? streak + 1 : 0;
                if (streak >= 2) {
                    const r = await fbApi<Finish>(path(taskId), { method: "PUT" }).catch(() => null);
                    if (r?.connected) {
                        clearInterval(timer);
                        complete(r.message);
                    }
                }
            } finally {
                busy = false;
            }
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [taskId, showLive, complete]);

    return {
        active: taskId !== null || starting,
        starting,
        liveViewUrl: live?.url ?? null,
        checking,
        note,
        error,
        start: () => void start(),
        finish: () => void finish(),
        cancel,
    };
}
