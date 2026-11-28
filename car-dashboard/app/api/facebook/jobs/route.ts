import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { toJobDto } from "@/lib/facebook/account";

// Activity feed of the workspace: active jobs first, then the latest finished.
export async function GET() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const [active, recent] = await Promise.all([
        prisma.fbJob.findMany({ where: { userId: user.id, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "asc" }, take: 20 }),
        prisma.fbJob.findMany({ where: { userId: user.id, status: { notIn: ["queued", "running"] } }, orderBy: { finishedAt: "desc" }, take: 12 }),
    ]);
    return NextResponse.json({ jobs: [...active, ...recent].map(toJobDto) }, { headers: { "Cache-Control": "no-store" } });
}
