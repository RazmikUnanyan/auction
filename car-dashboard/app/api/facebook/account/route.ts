import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { getOrCreateAccount, toAccountDto } from "@/lib/facebook/account";
import { FB_CONDITIONS } from "@/lib/facebook/constants";

const FREQUENCIES = ["daily", "every_2_days", "every_3_days", "weekly"] as const;

const patchSchema = z
    .object({
        paused: z.boolean().optional(),
        timezone: z.string().min(1).max(64).optional(),
        defaultZip: z.string().trim().regex(/^(\d{5})?$/, "ZIP must be 5 digits").transform((v) => v || null).nullable().optional(),
        defaultCity: z.string().trim().max(80).transform((v) => v || null).nullable().optional(),
        defaultCondition: z.enum(FB_CONDITIONS).nullable().optional(),
        defaultFrequency: z.enum(FREQUENCIES).optional(),
        maxPostsPerDay: z.number().int().min(1).max(100).optional(),
    })
    .strict();

function isValidTimeZone(tz: string): boolean {
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return true;
    } catch {
        return false;
    }
}

export async function GET() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    return NextResponse.json({ account: toAccountDto(await getOrCreateAccount(user.id)) });
}

// Settings: global pause, timezone and defaults.
export async function PATCH(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const parsed = await parseJson(req, patchSchema);
    if (!parsed.ok) return parsed.response;
    if (parsed.data.timezone && !isValidTimeZone(parsed.data.timezone)) return fbError(400, "Unknown timezone.");
    await getOrCreateAccount(user.id);
    const account = await prisma.fbAccount.update({ where: { userId: user.id }, data: parsed.data });
    return NextResponse.json({ account: toAccountDto(account) });
}
