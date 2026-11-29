import { FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { workerBaseUrl, workerHeaders } from "@/lib/facebook/worker";

export const dynamic = "force-dynamic";
// The stream is long-lived; the panel's EventSource reconnects when the function ends.
export const maxDuration = 300;

// Server-Sent Events: the bot browser's screen for the live view panel,
// proxied from the worker for the signed-in user only.
export async function GET(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    let upstream: Response;
    try {
        upstream = await fetch(`${workerBaseUrl()}/live/stream?userId=${encodeURIComponent(user.id)}`, {
            headers: workerHeaders(),
            signal: req.signal,
            cache: "no-store",
        });
    } catch {
        return new Response("event: offline\ndata: {}\n\n", { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
    }
    if (!upstream.ok || !upstream.body) {
        return new Response("event: offline\ndata: {}\n\n", { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
    }
    return new Response(upstream.body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
