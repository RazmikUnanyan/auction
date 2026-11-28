import { createHash } from "node:crypto";
import type { FbCar } from "@prisma/client";
import { FB_DESCRIPTION_TARGET } from "@/lib/facebook/constants";

// AI car description: one call per car, cached by inputHash. The input is a
// compact JSON of non-empty fields with short keys plus the user's notes — no
// photos, no VIN decode dump. Bump PROMPT_VERSION when SYSTEM_PROMPT changes so
// cached texts are regenerated on the next explicit "Generate".

export const PROMPT_VERSION = 1;

export const SYSTEM_PROMPT = [
    "You write used-car listings for Facebook Marketplace.",
    "Use only the facts given. Never invent features, history, condition or warranty.",
    "Plain text, short paragraphs, no markdown, at most one emoji.",
    `Length ${FB_DESCRIPTION_TARGET.min}-${FB_DESCRIPTION_TARGET.max} characters.`,
    "Do not repeat the VIN. End with a short call to action to message the seller.",
].join(" ");

export const DESCRIPTION_MAX_OUTPUT_TOKENS = 400;

type DescriptionSource = Pick<
    FbCar,
    | "year" | "make" | "model" | "trim" | "body" | "engine" | "drivetrain" | "fuel" | "transmission"
    | "price" | "mileage" | "city" | "condition" | "exteriorColor" | "interiorColor" | "titleStatus" | "notes"
>;

const SHORT_KEYS: Record<keyof DescriptionSource, string> = {
    year: "y", make: "mk", model: "md", trim: "tr", body: "bd", engine: "en", drivetrain: "dt",
    fuel: "fu", transmission: "tx", price: "usd", mileage: "mi", city: "loc", condition: "cond",
    exteriorColor: "ext", interiorColor: "int", titleStatus: "title", notes: "notes",
};

export function buildDescriptionInput(car: DescriptionSource): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    for (const key of Object.keys(SHORT_KEYS) as (keyof DescriptionSource)[]) {
        const v = car[key];
        if (v === null || v === undefined || v === "") continue;
        out[SHORT_KEYS[key]] = typeof v === "string" ? v.trim() : v;
    }
    return out;
}

export function descriptionInputHash(input: Record<string, string | number>): string {
    // Object.keys order above is fixed, so JSON.stringify is stable.
    return createHash("sha256").update(`v${PROMPT_VERSION}:${JSON.stringify(input)}`).digest("hex").slice(0, 32);
}

export function descriptionUserMessage(input: Record<string, string | number>): string {
    return `Car JSON: ${JSON.stringify(input)}`;
}
