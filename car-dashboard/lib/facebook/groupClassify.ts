import { Type } from "@google/genai";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AiUnavailableError, generateJson } from "@/lib/facebook/ai";
import { CAR_GROUP_CATEGORIES, GROUP_CATEGORIES, GROUP_RELEVANCE } from "@/lib/facebook/constants";
import { groupNameHash, prefilterGroup } from "@/lib/facebook/groupPrefilter";

// Group classification: free prefilter first, then only unresolved groups go to
// Gemini in batches of 50. Results are cached by name hash: a group is never
// reclassified unless it was renamed.

const BATCH = 50;

const SYSTEM = `You rate Facebook groups for a used-car seller who wants to share Marketplace car listings.
For each group return:
- relevance: high (people buy/sell cars or local items there), medium (car fans or broad local community where a listing may fit), low (posting a car listing would be off-topic);
- category: car_sales (buying/selling cars, trucks, dealers, car marketplace) | auto_enthusiasts (car clubs, a make/model community, car meets, mechanics, parts) | local_buy_sell (general buy & sell, not car-specific) | unrelated;
- location: city or region if the name shows one, else "";
- reason: max 80 characters, English.
Judge by the name only. Return one item per input id.`;

const aiItem = z.object({
    id: z.string(),
    relevance: z.enum(GROUP_RELEVANCE),
    category: z.enum(GROUP_CATEGORIES),
    location: z.string().max(120).optional().default(""),
    reason: z.string().optional().default(""),
});
const aiResult = z.array(aiItem);

const RESPONSE_SCHEMA = {
    type: Type.ARRAY,
    items: {
        type: Type.OBJECT,
        properties: {
            id: { type: Type.STRING },
            relevance: { type: Type.STRING, enum: [...GROUP_RELEVANCE] },
            category: { type: Type.STRING, enum: [...GROUP_CATEGORIES] },
            location: { type: Type.STRING },
            reason: { type: Type.STRING },
        },
        required: ["id", "relevance", "category", "reason"],
    },
};

export type ClassifyResult = { prefiltered: number; ai: number; pending: number; aiError: string | null };

export async function classifyUserGroups(userId: string): Promise<ClassifyResult> {
    const [account, groups] = await Promise.all([
        prisma.fbAccount.findUnique({ where: { userId }, select: { defaultCity: true } }),
        prisma.fbGroup.findMany({ where: { userId, status: "active" }, select: { id: true, name: true, classifiedNameHash: true } }),
    ]);
    const city = account?.defaultCity ?? null;
    const todo = groups.filter((g) => g.classifiedNameHash !== groupNameHash(g.name));

    let prefiltered = 0;
    const unresolved: typeof todo = [];
    for (const g of todo) {
        const v = prefilterGroup(g.name, city);
        if (!v) {
            unresolved.push(g);
            continue;
        }
        await prisma.fbGroup.update({
            where: { id: g.id },
            data: { ...v, classifiedBy: "prefilter", classifiedNameHash: groupNameHash(g.name) },
        });
        prefiltered++;
    }

    let ai = 0;
    let aiError: string | null = null;
    for (let i = 0; i < unresolved.length && !aiError; i += BATCH) {
        const batch = unresolved.slice(i, i + BATCH);
        // Short ids ("1", "2", …) instead of cuids: fewer tokens in and out.
        const input = JSON.stringify({ city: city ?? "", groups: batch.map((g, k) => ({ id: String(k + 1), name: g.name.slice(0, 120) })) });
        try {
            const items = await generateJson(
                { userId, purpose: "group_classify", system: SYSTEM, input, maxOutputTokens: 60 * batch.length + 200, responseSchema: RESPONSE_SCHEMA },
                (v) => aiResult.parse(v)
            );
            for (const item of items) {
                const g = batch[Number(item.id) - 1];
                if (!g) continue;
                await prisma.fbGroup.update({
                    where: { id: g.id },
                    data: {
                        relevance: item.relevance,
                        category: item.category,
                        location: item.location.trim() || null,
                        reason: item.reason.slice(0, 80) || null,
                        classifiedBy: "ai",
                        classifiedNameHash: groupNameHash(g.name),
                    },
                });
                ai++;
            }
        } catch (e) {
            aiError = e instanceof AiUnavailableError ? e.message : "AI classification failed. Try again later.";
            console.warn("[fb] group classification failed", e);
        }
    }
    // A group that turned out not to be about cars can't stay enabled.
    await prisma.fbGroup.updateMany({ where: { userId, enabled: true, NOT: { category: { in: [...CAR_GROUP_CATEGORIES] } } }, data: { enabled: false } });
    return { prefiltered, ai, pending: unresolved.length - ai, aiError };
}
