// Browser-side fetch helper for /api/facebook/*. Throws FbApiError with the
// server's human-readable message, so components can show it as-is.

export class FbApiError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
    }
}

export async function fbApi<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    let resp: Response;
    try {
        resp = await fetch(`/api/facebook${path}`, {
            method: init.method ?? (init.body === undefined ? "GET" : "POST"),
            headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
    } catch {
        throw new FbApiError("No connection. Check your internet and try again.", 0);
    }
    const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
    if (!resp.ok) throw new FbApiError(data.error ?? "Something went wrong. Please try again.", resp.status);
    return data;
}
