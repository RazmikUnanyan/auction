import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { toJobDto } from "@/lib/facebook/account";

export const maxDuration = 300;

// Activity feed of the workspace: active jobs first, then the latest finished.
// Polled while the page is open, which also keeps the bot running due jobs.
export async function GET() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const [active, recent] = await Promise.all([
        prisma.fbJob.findMany({ where: { userId: user.id, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "asc" }, take: 20 }),
        prisma.fbJob.findMany({ where: { userId: user.id, status: { notIn: ["queued", "running"] } }, orderBy: { finishedAt: "desc" }, take: 12 }),
    ]);
    waitUntil(import("@/lib/facebook/bot/runner").then((m) => m.kickBot(user.id)).catch(() => undefined));
    return NextResponse.json({ jobs: [...active, ...recent].map(toJobDto) }, { headers: { "Cache-Control": "no-store" } });
}
