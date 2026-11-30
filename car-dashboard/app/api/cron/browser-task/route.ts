import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { runBrowserTask } from "@/lib/agent";
import { CRON_TASKS } from "@/lib/cron-tasks";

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

// Vercel Cron: runs the prepared tasks from lib/cron-tasks.ts one by one.
export async function GET(req: Request) {
    if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const results: { name: string; taskId?: string; error?: string }[] = [];
    for (const t of CRON_TASKS) {
        const user = await prisma.user.findUnique({ where: { email: t.userEmail.toLowerCase() }, select: { id: true } });
        if (!user) {
            results.push({ name: t.name, error: "user not found" });
            continue;
        }
        try {
            const { taskId } = await runBrowserTask(user.id, t.task, { proxies: t.proxies, schema: t.schema, source: "cron" });
            results.push({ name: t.name, taskId });
        } catch (e) {
            results.push({ name: t.name, error: e instanceof Error ? e.message : "failed" });
        }
    }
    return NextResponse.json({ ok: true, results });
}
