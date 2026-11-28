// Where the app reaches the worker's live view server. Locally the worker
// runs on the same machine; in production WORKER_PUBLIC_URL points to it.
export function workerBaseUrl(): string {
    const port = Number(process.env.WORKER_LIVE_PORT) || 3101;
    return (process.env.WORKER_PUBLIC_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

export function workerHeaders(): Record<string, string> {
    return process.env.WORKER_SECRET ? { "x-worker-secret": process.env.WORKER_SECRET } : {};
}
