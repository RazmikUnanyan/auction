import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";
import { workerBaseUrl, workerHeaders } from "@/lib/facebook/worker";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
    action: z.enum(["proxy-check", "proxy-set", "proxy-clear"]),
    userId: z.string().min(5).max(40),
    url: z.string().max(500).optional(),
    force: z.boolean().optional(),
});

// Admin only: check / assign / remove an account's proxy. The check has to run
// on the bot's server (that is where the browser goes out through the proxy),
// so the request is forwarded to the worker.
export async function POST(req: Request) {
    const user = await getCurrentUser();
    if (!isAdminEmail(user?.email)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
    const { action, ...body } = parsed.data;
    try {
        const res = await fetch(`${workerBaseUrl()}/admin/${action}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...workerHeaders() },
            body: JSON.stringify(body),
            cache: "no-store",
            signal: AbortSignal.timeout(45_000),
        });
        const json = await res.json().catch(() => ({ error: `Bot answered ${res.status}` }));
        return NextResponse.json(json, { status: res.status });
    } catch {
        return NextResponse.json({ error: "The bot is not reachable." }, { status: 503 });
    }
}
