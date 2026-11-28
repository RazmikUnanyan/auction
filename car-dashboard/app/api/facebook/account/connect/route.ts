import { NextResponse } from "next/server";
import { FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { activeJob, createUserJob, getOrCreateAccount, toJobDto } from "@/lib/facebook/account";

// "Connect Facebook" / "Open session to resolve": queues a connect_account job.
// The worker opens a visible login window; the user logs in themselves.
// An already active connect job is returned instead of creating a second one.
export async function POST() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    await getOrCreateAccount(user.id);
    const existing = await activeJob(user.id, "connect_account");
    if (existing) return NextResponse.json({ job: toJobDto(existing) });
    const job = await createUserJob(user.id, "connect_account", {});
    return NextResponse.json({ job: toJobDto(job) }, { status: 201 });
}
