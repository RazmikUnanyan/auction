import { Stagehand, browserbase } from "@browserbasehq/stagehand";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { browserbaseApiKey, createSession, releaseSession } from "@/lib/browserbase";
import { ALLOWED_DOMAINS, MAX_CONCURRENT_SESSIONS, SESSION_TIMEOUT_SEC, STAGEHAND_MODEL, checkTask, startUrl } from "@/lib/config";

// The AI agent in a cloud browser: opens the site named in the task, then
// either extracts data (questions: "return / get / what …") or performs the
// action (act). The Browserbase session is always ended afterwards, success
// or not, and the task row goes running -> done { result } | failed { error }.

export class TaskRejectedError extends Error {}

export type TaskOptions = {
    proxies?: boolean;
    source?: "user" | "cron";
    // Structured result for extract tasks (zod). Default: { extraction: string }.
    schema?: z.ZodType;
};

// Marker cookie: shows on the next run that the user's context (cookies,
// logins) survived between sessions.
const MARKER = "af_agent_last_run";

const EXTRACT_RE = /(^|\s)(верни|вернуть|получи|достань|прочитай|скажи|найди|какой|какая|какие|что |сколько|return|extract|get |read |find |what |which |how many|list )/i;

function isExtract(task: string): boolean {
    return EXTRACT_RE.test(` ${task}`);
}

// Guards + a new cloud session + the task row. Throws TaskRejectedError with a
// message for the user when the task may not run.
export async function prepareBrowserTask(userId: string, task: string, opts: TaskOptions = {}): Promise<{ taskId: string; sessionId: string }> {
    const problem = checkTask(task);
    if (problem) throw new TaskRejectedError(problem);

    // Rows of crashed runs stop counting once their session has surely timed out.
    const since = new Date(Date.now() - (SESSION_TIMEOUT_SEC + 60) * 1000);
    const running = await prisma.browserTask.count({ where: { userId, status: "running", createdAt: { gte: since } } });
    if (running >= MAX_CONCURRENT_SESSIONS) {
        throw new TaskRejectedError(`You already have ${running} browser sessions running (limit ${MAX_CONCURRENT_SESSIONS}). Wait for one to finish.`);
    }

    const { sessionId } = await createSession(userId, { proxies: opts.proxies === true });
    const row = await prisma.browserTask.create({
        data: { userId, task, proxies: opts.proxies === true, sessionId, source: opts.source ?? "user" },
    });
    return { taskId: row.id, sessionId };
}

// Runs a prepared task to the end. Never throws: the outcome is in the DB.
export async function executeBrowserTask(taskId: string, opts: Pick<TaskOptions, "schema"> = {}): Promise<void> {
    const row = await prisma.browserTask.findUnique({ where: { id: taskId } });
    if (!row?.sessionId) return;
    const sessionId = row.sessionId;

    let stagehand: Stagehand | null = null;
    let browser: Awaited<ReturnType<typeof browserbase.connect>> | null = null;
    try {
        const url = startUrl(row.task);
        if (!url) throw new TaskRejectedError("Name the site to open.");

        browser = await browserbase.connect({ apiKey: browserbaseApiKey(), sessionId });
        // Second line of defence: the browser itself refuses other sites.
        await browser.context
            .setDomainPolicy({ allowedDomains: ALLOWED_DOMAINS.flatMap((d) => [d, `*.${d}`]) })
            .catch(() => undefined);

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) throw new Error("GEMINI_API_KEY is not set: the agent has no model.");
        stagehand = await Stagehand.create({ browser, model: { modelName: STAGEHAND_MODEL, apiKey } });

        const page = (await browser.context.activePage()) ?? (await browser.context.newPage());
        await page.goto(url);

        // Did the context remember the previous run?
        const before = await browser.context.cookies(url);
        const rememberedFrom = before.find((c) => c.name === MARKER)?.value ?? null;
        await browser.context.addCookies([{ name: MARKER, value: new Date().toISOString(), url, expires: Math.floor(Date.now() / 1000) + 90 * 24 * 3600 }]);

        let data: unknown;
        if (isExtract(row.task)) {
            const res = opts.schema ? await stagehand.extract(row.task, opts.schema) : await stagehand.extract(row.task);
            data = res.data;
        } else {
            const res = await stagehand.act(row.task);
            data = res;
        }

        const result = { data, url: page.url(), contextRememberedFrom: rememberedFrom };
        await prisma.browserTask.update({
            where: { id: taskId },
            data: { status: "done", result: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue, finishedAt: new Date() },
        });
    } catch (e) {
        const message = e instanceof TaskRejectedError ? e.message : humanError(e);
        console.error(`[agent] task ${taskId} failed:`, e instanceof Error ? e.message : e);
        await prisma.browserTask
            .update({ where: { id: taskId }, data: { status: "failed", error: message, finishedAt: new Date() } })
            .catch(() => undefined);
    } finally {
        await stagehand?.close().catch(() => undefined);
        await browser?.close().catch(() => undefined);
        await releaseSession(sessionId); // keepAlive sessions don't end on disconnect
    }
}

// prepare + execute in one call (cron and scripts).
export async function runBrowserTask(userId: string, task: string, opts: TaskOptions = {}): Promise<{ taskId: string }> {
    const { taskId } = await prepareBrowserTask(userId, task, opts);
    await executeBrowserTask(taskId, { schema: opts.schema });
    return { taskId };
}

function humanError(e: unknown): string {
    const msg = e instanceof Error ? e.message : String(e);
    if (/timeout|timed out/i.test(msg)) return "The site didn't respond in time. Try again.";
    if (/domain|blocked|not allowed/i.test(msg)) return "The agent tried to open a site that isn't allowed.";
    if (/api key|unauthori[sz]ed|401|403/i.test(msg)) return "The AI model or the cloud browser rejected the key. Check the settings.";
    return `The agent couldn't finish the task: ${msg.slice(0, 200)}`;
}
