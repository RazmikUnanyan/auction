import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { CDPSession, Page } from "playwright";
import { z } from "zod";
import { env } from "./env";

// Live view of the bot's browser inside the app (local replacement for noVNC).
// The worker streams CDP screencast frames over Server-Sent Events and accepts
// clicks/keys only while the page is marked interactive (connect_account: the
// user logs in or resolves a checkpoint themselves). The app proxies both
// through /api/facebook/live with the user's session, so this server is never
// opened by a browser directly. Locally it listens on 127.0.0.1; on a server on
// 0.0.0.0 behind HTTPS (Caddy), and then every request needs WORKER_SECRET.
// GET /health (no secret, no data) is for the container health check.
// POST /admin/<action> (secret required) serves the admin page (proxy setup).

type Target = { page: Page; interactive: boolean; label: string; cdp: CDPSession | null; casting: boolean };
type Frame = { data: string; width: number; height: number };

const targets = new Map<string, Target>();
const subscribers = new Map<string, Set<ServerResponse>>();
const lastFrame = new Map<string, Frame>();

function send(res: ServerResponse, event: string, data: unknown) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
function broadcast(userId: string, event: string, data: unknown) {
    for (const res of subscribers.get(userId) ?? []) send(res, event, data);
}
function stateOf(userId: string) {
    const t = targets.get(userId);
    return t ? { active: true, interactive: t.interactive, label: t.label, url: safeUrl(t.page) } : { active: false, interactive: false, label: null, url: null };
}
function safeUrl(page: Page): string | null {
    try {
        const u = new URL(page.url());
        return u.origin + u.pathname;
    } catch {
        return null;
    }
}

async function startCast(userId: string) {
    const t = targets.get(userId);
    if (!t || t.casting || !subscribers.get(userId)?.size) return;
    t.casting = true;
    try {
        t.cdp = await t.page.context().newCDPSession(t.page);
        t.cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number; metadata: { deviceWidth: number; deviceHeight: number } }) => {
            const frame = { data: f.data, width: Math.round(f.metadata.deviceWidth), height: Math.round(f.metadata.deviceHeight) };
            lastFrame.set(userId, frame);
            broadcast(userId, "frame", frame);
            void t.cdp?.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
        });
        await t.cdp.send("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: 1280, maxHeight: 900, everyNthFrame: 1 });
    } catch {
        t.casting = false;
        t.cdp = null;
    }
}

async function stopCast(t: Target) {
    if (!t.casting) return;
    t.casting = false;
    await t.cdp?.send("Page.stopScreencast").catch(() => undefined);
    await t.cdp?.detach().catch(() => undefined);
    t.cdp = null;
}

// Handlers call this with the page the bot is working on.
export async function attachLive(userId: string, page: Page, opts: { interactive: boolean; label: string }) {
    const prev = targets.get(userId);
    if (prev?.page === page && prev.interactive === opts.interactive && prev.label === opts.label) return;
    if (prev) await stopCast(prev);
    targets.set(userId, { page, interactive: opts.interactive, label: opts.label, cdp: null, casting: false });
    page.once("close", () => {
        if (targets.get(userId)?.page === page) void detachLive(userId);
    });
    page.on("framenavigated", (fr) => {
        if (fr === page.mainFrame() && targets.get(userId)?.page === page) broadcast(userId, "state", stateOf(userId));
    });
    broadcast(userId, "state", stateOf(userId));
    await startCast(userId);
}

export async function detachLive(userId: string) {
    const t = targets.get(userId);
    if (!t) return;
    targets.delete(userId);
    await stopCast(t);
    broadcast(userId, "state", stateOf(userId));
}

const inputSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("click"), x: z.number().min(0).max(4000), y: z.number().min(0).max(4000) }),
    z.object({ type: z.literal("wheel"), dy: z.number().min(-5000).max(5000) }),
    z.object({ type: z.literal("key"), key: z.enum(["Enter", "Backspace", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete", "Home", "End"]) }),
    z.object({ type: z.literal("text"), text: z.string().min(1).max(500) }),
]);
export type LiveInput = z.infer<typeof inputSchema>;

async function handleInput(userId: string, input: LiveInput): Promise<{ ok: boolean; error?: string }> {
    const t = targets.get(userId);
    if (!t) return { ok: false, error: "The bot has no open page." };
    if (!t.interactive) return { ok: false, error: "View only: the bot is working on this page." };
    const p = t.page;
    switch (input.type) {
        case "click":
            await p.mouse.click(input.x, input.y);
            break;
        case "wheel":
            await p.mouse.wheel(0, input.dy);
            break;
        case "key":
            await p.keyboard.press(input.key);
            break;
        case "text":
            await p.keyboard.type(input.text);
            break;
    }
    return { ok: true };
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

function authorized(req: IncomingMessage): boolean {
    if (!env.workerSecret) return LOOPBACK.has(env.liveHost); // local only
    const got = Buffer.from(String(req.headers["x-worker-secret"] ?? ""));
    const want = Buffer.from(env.workerSecret);
    return got.length === want.length && timingSafeEqual(got, want);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
    let raw = "";
    for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 10_000) throw new Error("body too large");
    }
    return JSON.parse(raw || "null");
}

export type AdminHandler = (action: string, body: unknown) => Promise<{ status: number; body: unknown }>;

export function startLiveServer(health: () => Record<string, unknown> = () => ({}), admin?: AdminHandler) {
    if (!LOOPBACK.has(env.liveHost) && env.workerSecret.length < 32) {
        throw new Error(`WORKER_LIVE_HOST=${env.liveHost} exposes the live view: set WORKER_SECRET (32+ random characters, the same value in the app).`);
    }
    const server = createServer(async (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (req.method === "GET" && url.pathname === "/health") {
            res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({ ok: true, ...health() }));
            return;
        }
        if (req.method === "POST" && url.pathname.startsWith("/admin/") && admin) {
            if (!authorized(req)) {
                res.writeHead(403).end();
                return;
            }
            let out: { status: number; body: unknown };
            try {
                out = await admin(url.pathname.slice("/admin/".length), await readBody(req));
            } catch (e) {
                out = { status: 500, body: { error: e instanceof Error ? e.message : "Failed." } };
            }
            res.writeHead(out.status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(out.body));
            return;
        }
        const userId = url.searchParams.get("userId") ?? "";
        if (!authorized(req) || !/^[\w-]{5,40}$/.test(userId)) {
            res.writeHead(403).end();
            return;
        }
        if (req.method === "GET" && url.pathname === "/live/stream") {
            res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
            let set = subscribers.get(userId);
            if (!set) subscribers.set(userId, (set = new Set()));
            set.add(res);
            send(res, "state", stateOf(userId));
            const f = lastFrame.get(userId);
            if (f && targets.has(userId)) send(res, "frame", f);
            void startCast(userId);
            const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
            req.on("close", () => {
                clearInterval(ping);
                set.delete(res);
                const t = targets.get(userId);
                if (!set.size && t) void stopCast(t);
            });
            return;
        }
        if (req.method === "POST" && url.pathname === "/live/input") {
            try {
                const input = inputSchema.parse(await readBody(req));
                const out = await handleInput(userId, input);
                res.writeHead(out.ok ? 200 : 409, { "Content-Type": "application/json" }).end(JSON.stringify(out));
            } catch {
                res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: false, error: "Bad input." }));
            }
            return;
        }
        res.writeHead(404).end();
    });
    server.on("error", (e) => console.warn("[worker] live view server error:", e.message));
    server.listen(env.livePort, env.liveHost, () => console.log(`[worker] live view on http://${env.liveHost}:${env.livePort}`));
    return server;
}
