import { prisma } from "@/lib/prisma";
import { FB_NOT_FOUND, FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { descriptionRequestSchema } from "@/lib/facebook/schemas";
import { buildDescriptionInput, descriptionInputHash } from "@/lib/facebook/description";
import { buildHeaderLines } from "@/lib/description";
import { generateFacebookListingParagraph } from "@/lib/gemini";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 60;

// Description for a Facebook car, built the same way as the app's "Publish to
// Facebook" modal: a fixed header from the car's fields (buildHeaderLines in
// lib/description.ts: "2013 Toyota Highlander - Clean Title / Price / VIN /
// miles") plus one AI paragraph from generateFacebookListingParagraph
// (lib/gemini.ts). If the car data is unchanged since the last generation and
// regenerate is false, the saved text is returned with no AI call
// (header X-Fb-Cached: 1). The user-edited text is saved via PATCH /cars/[id].
export async function POST(req: Request, { params }: Ctx) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const { id } = await params;
    const parsed = await parseJson(req, descriptionRequestSchema);
    if (!parsed.ok) return parsed.response;

    const car = await prisma.fbCar.findFirst({ where: { id, userId: user.id } });
    if (!car) return FB_NOT_FOUND();
    if (!car.make && !car.model) return fbError(400, "Add at least the make and model first.");

    const hash = descriptionInputHash(buildDescriptionInput(car));
    if (!parsed.data.regenerate && car.descriptionAi && car.descriptionInputHash === hash) {
        return new Response(car.descriptionAi, { headers: { "Content-Type": "text/plain; charset=utf-8", "X-Fb-Cached": "1" } });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return fbError(503, "AI is not configured on the server.");

    // The paragraph talks about the car's features only; FbCar has no option
    // list, so its descriptive fields and the user's notes stand in for it.
    const features = [
        car.trim && `${car.trim} trim`,
        car.body,
        car.engine && `${car.engine} engine`,
        car.drivetrain,
        car.transmission && `${car.transmission} transmission`,
        car.fuel,
        car.exteriorColor && `${car.exteriorColor} exterior`,
        car.interiorColor && `${car.interiorColor} interior`,
        ...(car.notes ?? "").split(/[,\n;]+/),
    ]
        .map((f) => (f ?? "").trim())
        .filter(Boolean);

    let paragraph: string;
    try {
        paragraph = await generateFacebookListingParagraph(apiKey, { features });
    } catch (e) {
        console.error("[fb] description failed", e);
        return fbError(502, "The AI service didn't respond. Try again in a minute.");
    }

    const header = buildHeaderLines(
        {
            year: car.year ? String(car.year) : "",
            make: car.make ?? "",
            model: car.model ?? "",
            trim: car.trim ?? "",
            price: car.price !== null ? String(car.price) : "",
            vin: car.vin,
            mileage: car.mileage !== null ? String(car.mileage) : "",
        },
        car.titleStatus
    ).join("\n");
    const text = [header, paragraph].filter(Boolean).join("\n\n");
    await prisma.fbCar.update({ where: { id: car.id }, data: { descriptionAi: text, descriptionInputHash: hash } });
    return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Fb-Cached": "0" } });
}
