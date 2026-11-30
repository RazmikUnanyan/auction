import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { prisma } from "@/lib/prisma";
import { BrowserbaseConfigError, getLiveViewUrl } from "@/lib/browserbase";
import { TaskRejectedError, executeBrowserTask, prepareBrowserTask } from "@/lib/agent";

export const runtime = "nodejs";
// The task keeps running after the response (waitUntil) within this limit.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const postSchema = z.object({
    task: z.string().trim().min(3).max(1000),
    proxies: z.boolean().optional(),
});

function error(status: number, message: string) {
    return NextResponse.json({ error: message }, { status });
}

// Starts a task: returns at once with the live view; the agent works in the background.
export async function POST(req: Request) {
    const user = await getCurrentUser();
    if (!user) return error(401, "Please sign in again.");
    const parsed = postSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return error(400, "Describe the task (3–1000 characters).");

    try {
        const { taskId, sessionId } = await prepareBrowserTask(user.id, parsed.data.task, { proxies: parsed.data.proxies, source: "user" });
        waitUntil(executeBrowserTask(taskId));
        return NextResponse.json({ taskId, sessionId, liveViewUrl: await getLiveViewUrl(sessionId) }, { status: 201 });
    } catch (e) {
        if (e instanceof TaskRejectedError) return error(422, e.message);
        if (e instanceof BrowserbaseConfigError) return error(503, e.message);
        console.error("[browser-task] start failed:", e instanceof Error ? e.message : e);
        return error(502, "Couldn't start the cloud browser. Try again in a minute.");
    }
}

// Status of one of the user's tasks, with a fresh live view URL while it runs.
export async function GET(req: Request) {
    const user = await getCurrentUser();
    if (!user) return error(401, "Please sign in again.");
    const taskId = new URL(req.url).searchParams.get("taskId") ?? "";
    const task = await prisma.browserTask.findFirst({ where: { id: taskId, userId: user.id } });
    if (!task) return error(404, "Task not found.");
    const liveViewUrl = task.status === "running" && task.sessionId ? await getLiveViewUrl(task.sessionId) : null;
    return NextResponse.json({
        taskId: task.id,
        status: task.status,
        task: task.task,
        result: task.result,
        error: task.error,
        sessionId: task.sessionId,
        liveViewUrl,
        createdAt: task.createdAt,
        finishedAt: task.finishedAt,
    });
}
