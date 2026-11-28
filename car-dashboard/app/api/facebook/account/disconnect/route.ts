import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { getOrCreateAccount, toAccountDto } from "@/lib/facebook/account";

// Wipes the stored Facebook session and cancels every queued job of the user.
export async function POST() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    await getOrCreateAccount(user.id);
    const running = await prisma.fbJob.count({ where: { userId: user.id, status: "running" } });
    if (running) return fbError(409, "The bot is working right now. Wait for it to finish, then disconnect.");

    const [account] = await prisma.$transaction([
        prisma.fbAccount.update({
            where: { userId: user.id },
            data: { storageStateEnc: null, status: "needs_login", statusReason: null, checkpointShotUrl: null, lastVerifiedAt: null },
        }),
        prisma.fbJob.updateMany({
            where: { userId: user.id, status: "queued" },
            data: { status: "cancelled", finishedAt: new Date(), userMessage: "Cancelled: Facebook was disconnected." },
        }),
    ]);
    return NextResponse.json({ account: toAccountDto(account) });
}
