import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser } from "@/lib/facebook/auth";
import { toJobDto } from "@/lib/facebook/account";

type Ctx = { params: Promise<{ id: string }> };

// Polled by the UI every 2 s while a job is active.
export async function GET(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const job = await prisma.fbJob.findFirst({ where: { id: (await params).id, userId: user.id } });
    if (!job) return FB_NOT_FOUND();
    return NextResponse.json({ job: toJobDto(job) }, { headers: { "Cache-Control": "no-store" } });
}

// Cancels a job that has not started yet.
export async function DELETE(_req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { count } = await prisma.fbJob.updateMany({
        where: { id: (await params).id, userId: user.id, status: "queued" },
        data: { status: "cancelled", finishedAt: new Date(), userMessage: "Cancelled by you." },
    });
    if (!count) return fbError(409, "The job has already started or finished.");
    const job = await prisma.fbJob.findFirst({ where: { id: (await params).id, userId: user.id } });
    return job ? NextResponse.json({ job: toJobDto(job) }) : FB_NOT_FOUND();
}
