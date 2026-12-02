import { Type } from "@google/genai";
import type { Locator, Page } from "playwright-core";
import { z } from "zod";
import { prisma as db } from "@/lib/prisma";
import type { FormStep } from "../selectors";
import { pruneAriaSnapshot } from "./match";
import { generateJson, tokensUsedToday } from "@/lib/facebook/ai";

// Selector self-healing: one Gemini call per breakage, not per job. Input is a
// pruned ARIA snapshot (interactive nodes, ≤ 200, text ≤ 60 chars); output is
// a role + name locator, validated to resolve to exactly one visible element
// of the expected role, then saved to FbSelectorOverride for every later job.

const DAILY_CAP = Number(process.env.FB_HEAL_DAILY_CAP) || 20;

const SYSTEM = `You fix a broken UI locator. Given an accessibility snapshot of a web page (one interactive node per line: role "name") and a target description, return the role and the exact accessible name of the one node that matches the target. If none matches, return role "none".`;

const resultSchema = z.object({ role: z.string(), name: z.string() });

export async function healSelector(page: Page, step: FormStep, ctx: { userId: string; jobId: string }): Promise<Locator | null> {
    const since = new Date(Date.now() - 86_400_000);
    if ((await db.fbSelectorHealLog.count({ where: { createdAt: { gte: since } } })) >= DAILY_CAP) return null;

    const yaml = await page.locator("body").ariaSnapshot({ timeout: 5000 }).catch(() => "");
    const snapshot = pruneAriaSnapshot(yaml);
    if (!snapshot) return null;

    const before = await tokensUsedToday(ctx.userId).catch(() => 0);
    let role = "none";
    let name = "";
    try {
        const r = await generateJson(
            {
                userId: ctx.userId,
                purpose: "selector_heal",
                system: SYSTEM,
                input: `Target: ${step.description} (expected role: ${step.role})\n\nSnapshot:\n${snapshot}`,
                maxOutputTokens: 80,
                responseSchema: { type: Type.OBJECT, properties: { role: { type: Type.STRING }, name: { type: Type.STRING } }, required: ["role", "name"] },
            },
            (v) => resultSchema.parse(v)
        );
        role = r.role.trim().toLowerCase();
        name = r.name.trim();
    } catch (e) {
        console.warn("[bot] selector heal call failed", e);
    }
    const after = await tokensUsedToday(ctx.userId).catch(() => before);

    let loc: Locator | null = null;
    if (role === step.role && name) {
        const candidate = page.getByRole(step.role, { name, exact: true });
        if ((await candidate.count().catch(() => 0)) === 1 && (await candidate.isVisible().catch(() => false))) loc = candidate;
    }

    await db.fbSelectorHealLog.create({
        data: { jobId: ctx.jobId, step: step.step, role: role || null, name: name || null, success: Boolean(loc), tokensIn: Math.max(0, after - before) },
    });
    if (loc) {
        await db.fbSelectorOverride.upsert({ where: { step: step.step }, update: { role, name, hits: 0 }, create: { step: step.step, role, name } });
        console.log(`[bot] selector healed: ${step.label} → ${role} "${name}"`);
    }
    return loc;
}
