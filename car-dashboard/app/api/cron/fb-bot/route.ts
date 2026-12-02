import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { botTick } from "@/lib/facebook/bot/runner";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
    const secret = process.env.CRON_SECRET;
    if (!secret) return false;
    const got = Buffer.from(req.headers.get("authorization") ?? "");
    const want = Buffer.from(`Bearer ${secret}`);
    return got.length === want.length && timingSafeEqual(got, want);
}

// Vercel Cron: plans scheduled group posts and listing lookups, runs due jobs
// of all accounts, deletes old screenshots.
export async function GET(req: Request) {
    if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.json(await botTick({ cleanup: true }));
}
