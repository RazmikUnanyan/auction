import { NextResponse } from "next/server";
import type { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { canUseFbFeatures } from "@/lib/auth/admin";

// Access to the /facebook module: a logged-in user who has the FB role
// (FB_FEATURES_EMAILS / admin, see lib/auth/admin.ts). Every module query is
// then scoped by the returned user id.
export type FbUser = { id: string; email: string };

export async function getFbUser(): Promise<FbUser | null> {
    const user = await getCurrentUser();
    if (!user || !canUseFbFeatures(user.email)) return null;
    return { id: user.id, email: user.email };
}

export function fbError(status: number, message: string) {
    return NextResponse.json({ error: message }, { status });
}

export const FB_UNAUTHORIZED = () => fbError(401, "Please sign in again.");
export const FB_NOT_FOUND = () => fbError(404, "Not found.");

// Parses a JSON body with zod. Returns the data or a ready 400 response.
export async function parseJson<S extends z.ZodType>(
    req: Request,
    schema: S
): Promise<{ ok: true; data: z.infer<S> } | { ok: false; response: NextResponse }> {
    const raw: unknown = await req.json().catch(() => null);
    const result = schema.safeParse(raw ?? {});
    if (!result.success) {
        const first = result.error.issues[0];
        const where = first?.path.length ? `${first.path.join(".")}: ` : "";
        return { ok: false, response: fbError(400, `${where}${first?.message ?? "Invalid input"}`) };
    }
    return { ok: true, data: result.data };
}
