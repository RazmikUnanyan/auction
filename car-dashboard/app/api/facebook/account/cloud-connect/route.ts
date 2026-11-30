import { NextResponse } from "next/server";
import { FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { BrowserbaseConfigError } from "@/lib/browserbase";
import { CloudConnectError, cancelCloudConnect, cloudConnectStatus, finishCloudConnect, startCloudConnect } from "@/lib/facebook/cloudConnect";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

function failure(e: unknown, what: string) {
    if (e instanceof CloudConnectError || e instanceof BrowserbaseConfigError) return fbError(e instanceof BrowserbaseConfigError ? 503 : 409, e.message);
    console.error(`[fb cloud-connect] ${what} failed:`, e instanceof Error ? e.message : e);
    return fbError(502, "The cloud browser didn't respond. Try again in a minute.");
}

function taskIdOf(req: Request): string {
    return new URL(req.url).searchParams.get("taskId") ?? "";
}

// Opens facebook.com/login in the user's cloud browser and returns its live view.
export async function POST() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    try {
        return NextResponse.json(await startCloudConnect(user.id), { status: 201 });
    } catch (e) {
        return failure(e, "start");
    }
}

export async function GET(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    try {
        return NextResponse.json(await cloudConnectStatus(user.id, taskIdOf(req)));
    } catch (e) {
        return failure(e, "status");
    }
}

// "I've logged in": checks the login cookie and saves the account as connected.
export async function PUT(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    try {
        return NextResponse.json(await finishCloudConnect(user.id, taskIdOf(req)));
    } catch (e) {
        return failure(e, "finish");
    }
}

export async function DELETE(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    try {
        await cancelCloudConnect(user.id, taskIdOf(req));
        return NextResponse.json({ ok: true });
    } catch (e) {
        return failure(e, "cancel");
    }
}
