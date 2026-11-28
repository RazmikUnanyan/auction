import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { descriptionRequestSchema } from "@/lib/facebook/schemas";
import { AiUnavailableError, recordAiUsage, streamText } from "@/lib/facebook/ai";
import {
    DESCRIPTION_MAX_OUTPUT_TOKENS,
    SYSTEM_PROMPT,
    buildDescriptionInput,
    descriptionInputHash,
    descriptionUserMessage,
} from "@/lib/facebook/description";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

// Streams an AI description as text/plain. If car data is unchanged since the
// last generation and regenerate is false, returns the cached text with no AI
// call (header X-Fb-Cached: 1). The final, user-edited text is saved separately
// through PATCH /cars/[id] { description }.
export async function POST(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, descriptionRequestSchema);
    if (!parsed.ok) return parsed.response;

    const car = await prisma.fbCar.findFirst({ where: { id, userId: user.id } });
    if (!car) return FB_NOT_FOUND();

    const input = buildDescriptionInput(car);
    if (!input.mk && !input.md) return fbError(400, "Add at least the make and model first.");
    const hash = descriptionInputHash(input);

    if (!parsed.data.regenerate && car.descriptionAi && car.descriptionInputHash === hash) {
        await recordAiUsage(user.id, "description", null, true);
        return new Response(car.descriptionAi, { headers: { "Content-Type": "text/plain; charset=utf-8", "X-Fb-Cached": "1" } });
    }

    try {
        const stream = await streamText(
            {
                userId: user.id,
                purpose: "description",
                system: SYSTEM_PROMPT,
                input: descriptionUserMessage(input),
                maxOutputTokens: DESCRIPTION_MAX_OUTPUT_TOKENS,
            },
            async (text) => {
                if (text) await prisma.fbCar.update({ where: { id: car.id }, data: { descriptionAi: text, descriptionInputHash: hash } });
            }
        );
        return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Fb-Cached": "0" } });
    } catch (e) {
        if (e instanceof AiUnavailableError) return fbError(e.reason === "daily_limit" ? 429 : 503, e.message);
        console.error("[fb] description failed", e);
        return fbError(502, "The AI service didn't respond. Try again in a minute.");
    }
}
