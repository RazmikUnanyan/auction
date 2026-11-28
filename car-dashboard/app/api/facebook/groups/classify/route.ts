import { NextResponse } from "next/server";
import { FB_UNAUTHORIZED, getFbUser } from "@/lib/facebook/auth";
import { classifyUserGroups } from "@/lib/facebook/groupClassify";
import { listGroups } from "@/lib/facebook/groups";

export const maxDuration = 60;

// Classifies groups that are new or renamed: prefilter first, then Gemini in
// batches. Already classified groups cost nothing. Called after a sync.
export async function POST() {
    const user = await getFbUser();
    if (!user) return FB_UNAUTHORIZED();
    const result = await classifyUserGroups(user.id);
    return NextResponse.json({ result, groups: await listGroups(user.id) });
}
