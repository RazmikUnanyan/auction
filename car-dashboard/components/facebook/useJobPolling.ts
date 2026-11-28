"use client";

import { useEffect, useRef, useState } from "react";
import type { JobDto } from "@/lib/facebook/account";

// Polls /api/facebook/jobs/[id] every 2 s only while the job is queued or
// running, then stops and calls onFinished once.
export function useJobPolling(job: JobDto | null, onFinished: (job: JobDto) => void): JobDto | null {
    const [current, setCurrent] = useState(job);
    const [prevJob, setPrevJob] = useState(job);
    const finishedRef = useRef(onFinished);
    useEffect(() => {
        finishedRef.current = onFinished;
    }, [onFinished]);

    // A new job passed in (e.g. after "Connect" was clicked) replaces the tracked one.
    if (job !== prevJob) {
        setPrevJob(job);
        setCurrent(job);
    }

    const id = current?.id;
    const active = current?.status === "queued" || current?.status === "running";
    useEffect(() => {
        if (!id || !active) return;
        let stopped = false;
        const tick = async () => {
            try {
                const resp = await fetch(`/api/facebook/jobs/${id}`, { cache: "no-store" });
                if (!resp.ok || stopped) return;
                const { job: next } = (await resp.json()) as { job: JobDto };
                if (stopped) return;
                setCurrent(next);
                if (next.status !== "queued" && next.status !== "running") finishedRef.current(next);
            } catch {
                // network blip: try again on the next tick
            }
        };
        const timer = setInterval(tick, 2000);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [id, active]);

    return current;
}
