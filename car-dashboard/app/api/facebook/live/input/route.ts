import { NextResponse } from "next/server";
import { z } from "zod";
import { FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { workerBaseUrl, workerHeaders } from "@/lib/facebook/worker";

// Clicks and keys from the live view panel. The worker accepts them only while
// the user logs in or resolves a checkpoint (connect_account); otherwise the
// view is read-only.
const schema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("click"), x: z.number().min(0).max(4000), y: z.number().min(0).max(4000) }).strict(),
    z.object({ type: z.literal("wheel"), dy: z.number().min(-5000).max(5000) }).strict(),
    z.object({ type: z.literal("key"), key: z.enum(["Enter", "Backspace", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete", "Home", "End"]) }).strict(),
    z.object({ type: z.literal("text"), text: z.string().min(1).max(500) }).strict(),
]);

export async function POST(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const parsed = await parseJson(req, schema);
    if (!parsed.ok) return parsed.response;
    try {
        const res = await fetch(`${workerBaseUrl()}/live/input?userId=${encodeURIComponent(user.id)}`, {
            method: "POST",
            headers: { ...workerHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify(parsed.data),
            cache: "no-store",
        });
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        return res.ok ? NextResponse.json({ ok: true }) : fbError(409, body.error ?? "The bot browser didn't accept the input.");
    } catch {
        return fbError(503, "The bot isn't running. Start it with npm run worker.");
    }
}
