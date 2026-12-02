import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { getLiveView } from "@/lib/browserbase";
import { CLAIMED } from "@/lib/facebook/bot/queue";

export const dynamic = "force-dynamic";

// The bot's cloud browser for the bot panel: the live view of the session that
// runs the user's current job (FbJob.lockedBy holds its Browserbase id).
export async function GET() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const job = await prisma.fbJob.findFirst({ where: { userId: user.id, status: "running" }, orderBy: { startedAt: "desc" }, select: { lockedBy: true } });
    const sessionId = job?.lockedBy && job.lockedBy !== CLAIMED ? job.lockedBy : null;
    const live = sessionId ? await getLiveView(sessionId) : null;
    return NextResponse.json({ liveViewUrl: live?.url ?? null, pageId: live?.pageId ?? null }, { headers: { "Cache-Control": "no-store" } });
}
