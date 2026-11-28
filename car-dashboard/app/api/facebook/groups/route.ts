import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { FB_UNAUTHORIZED, fbError, getFbUser, parseJson } from "@/lib/facebook/auth";
import { listGroups, saveGroupsSchema } from "@/lib/facebook/groups";
import { isCarGroup } from "@/lib/facebook/constants";

export async function GET() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    return NextResponse.json({ groups: await listGroups(user.id) });
}

// Saves group settings in bulk ("Save" on the groups page). Nothing is enabled
// until the user saves. Left groups and non-car groups can't be enabled.
export async function PATCH(req: Request) {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const parsed = await parseJson(req, saveGroupsSchema);
    if (!parsed.ok) return parsed.response;
    const ids = parsed.data.updates.map((u) => u.id);
    const owned = await prisma.fbGroup.findMany({ where: { userId: user.id, id: { in: ids } }, select: { id: true, status: true, category: true } });
    const byId = new Map(owned.map((g) => [g.id, g]));
    if (owned.length !== new Set(ids).size) return fbError(404, "Some groups were not found. Reload the page.");

    await prisma.$transaction(
        parsed.data.updates.map(({ id, ...data }) =>
            prisma.fbGroup.update({
                where: { id },
                data: { ...data, enabled: byId.get(id)?.status === "left" || !isCarGroup(byId.get(id)?.category) ? false : data.enabled },
            })
        )
    );
    return NextResponse.json({ groups: await listGroups(user.id) });
}
