import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig, type GenerateContentResponseUsageMetadata } from "@google/genai";
import { prisma } from "@/lib/prisma";

// The only entry point for Gemini in the Facebook module (the worker has a thin
// copy). Rules: thinking off/minimal, maxOutputTokens always set, usage of every
// call (and every cache hit) recorded in FbAiUsage, and a hard per-user daily
// token cap (AI_DAILY_TOKEN_LIMIT). Deterministic features never go through here.

export type AiPurpose = "description" | "group_classify" | "selector_heal";

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const DEFAULT_DAILY_LIMIT = 200_000;

export class AiUnavailableError extends Error {
    constructor(message: string, readonly reason: "no_key" | "daily_limit") {
        super(message);
    }
}

function model(): string {
    return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

function dailyLimit(): number {
    const n = Number(process.env.AI_DAILY_TOKEN_LIMIT);
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_DAILY_LIMIT;
}

let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new AiUnavailableError("AI is not configured on the server.", "no_key");
    client ??= new GoogleGenAI({ apiKey });
    return client;
}

// Gemini 3 models take a thinking level; 2.x models take a token budget.
function thinkingConfig(m: string): GenerateContentConfig["thinkingConfig"] {
    return /gemini-3/.test(m) ? { thinkingLevel: ThinkingLevel.MINIMAL } : { thinkingBudget: 0 };
}

function startOfUtcDay(d = new Date()): Date {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export async function tokensUsedToday(userId: string | null): Promise<number> {
    const agg = await prisma.fbAiUsage.aggregate({
        where: { userId, createdAt: { gte: startOfUtcDay() } },
        _sum: { inputTokens: true, outputTokens: true },
    });
    return (agg._sum.inputTokens ?? 0) + (agg._sum.outputTokens ?? 0);
}

export async function assertAiBudget(userId: string | null): Promise<void> {
    getClient();
    if ((await tokensUsedToday(userId)) >= dailyLimit()) {
        throw new AiUnavailableError("Daily AI limit reached. It resets at midnight UTC; everything else keeps working.", "daily_limit");
    }
}

export async function recordAiUsage(
    userId: string | null,
    purpose: AiPurpose,
    usage: GenerateContentResponseUsageMetadata | undefined | null,
    cached: boolean
): Promise<void> {
    await prisma.fbAiUsage.create({
        data: {
            userId,
            purpose,
            cached,
            inputTokens: cached ? 0 : (usage?.promptTokenCount ?? 0),
            // Thought tokens are billed as output, so they count against the cap too.
            outputTokens: cached ? 0 : (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
        },
    });
}

type StreamArgs = {
    userId: string;
    purpose: AiPurpose;
    system: string;
    input: string;
    maxOutputTokens: number;
    temperature?: number;
};

// Streams plain text. Usage is recorded once the stream completes; the caller
// gets the full text through onDone to persist it.
export async function streamText(args: StreamArgs, onDone: (fullText: string) => Promise<void>): Promise<ReadableStream<Uint8Array>> {
    await assertAiBudget(args.userId);
    const m = model();
    const stream = await getClient().models.generateContentStream({
        model: m,
        contents: [{ role: "user", parts: [{ text: args.input }] }],
        config: {
            systemInstruction: args.system,
            maxOutputTokens: args.maxOutputTokens,
            temperature: args.temperature ?? 0.7,
            thinkingConfig: thinkingConfig(m),
        },
    });

    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
        async start(controller) {
            let full = "";
            let usage: GenerateContentResponseUsageMetadata | undefined;
            try {
                for await (const chunk of stream) {
                    if (chunk.usageMetadata) usage = chunk.usageMetadata;
                    const text = chunk.text ?? "";
                    if (text) {
                        full += text;
                        controller.enqueue(encoder.encode(text));
                    }
                }
                await recordAiUsage(args.userId, args.purpose, usage, false);
                await onDone(full.trim());
                controller.close();
            } catch (e) {
                await recordAiUsage(args.userId, args.purpose, usage, false).catch(() => undefined);
                controller.error(e);
            }
        },
    });
}

type JsonArgs = Omit<StreamArgs, "userId"> & { userId: string | null; responseSchema: GenerateContentConfig["responseSchema"] };

// Structured output for parsed results (group classification, selector heal).
export async function generateJson<T>(args: JsonArgs, parse: (value: unknown) => T): Promise<T> {
    await assertAiBudget(args.userId);
    const m = model();
    const resp = await getClient().models.generateContent({
        model: m,
        contents: [{ role: "user", parts: [{ text: args.input }] }],
        config: {
            systemInstruction: args.system,
            maxOutputTokens: args.maxOutputTokens,
            temperature: args.temperature ?? 0,
            thinkingConfig: thinkingConfig(m),
            responseMimeType: "application/json",
            responseSchema: args.responseSchema,
        },
    });
    await recordAiUsage(args.userId, args.purpose, resp.usageMetadata, false);
    return parse(JSON.parse(resp.text ?? "null"));
}
