import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { activeJob, createUserJob, toJobDto } from "@/lib/facebook/account";

// The bot runs the queued job in this function after the response (waitUntil).
export const maxDuration = 300;

// "Find listing" / "Check link": queues a read-only find_listings job (or
// returns the active one). The bot reads Your listings and saves or fixes the
// listing links of published cars.
export async function POST() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const account = await prisma.fbAccount.findUnique({ where: { userId: user.id }, select: { status: true, paused: true } });
    if (account?.status !== "connected") return fbError(409, "Connect Facebook in Settings first.");
    if (account.paused) return fbError(409, "The bot is paused. Resume it in Settings first.");
    const existing = await activeJob(user.id, "find_listings");
    if (existing) return NextResponse.json({ job: toJobDto(existing) });
    const job = await createUserJob(user.id, "find_listings", {});
    return NextResponse.json({ job: toJobDto(job) }, { status: 201 });
}
