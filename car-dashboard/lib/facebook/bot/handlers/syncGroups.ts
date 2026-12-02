import { prisma as db } from "@/lib/prisma";
import { JobError } from "../errors";
import { humanPause, openGuardedSession } from "../accountSession";
import { parseGroupLinks, type RawLink } from "../groupsParse";
import { URLS } from "../selectors";
import type { Handler } from "./types";

// "Sync groups" (read-only): opens facebook.com/groups/joins, scrolls the list
// of groups the user is already a member of and reads the links. Nothing is
// clicked, joined or left. Upserts FbGroup; groups that disappeared become
// `left` and are disabled. Classification runs in the app afterwards.

const MAX_SCROLLS = 80;
const STABLE_ROUNDS = 3;

export const syncGroups: Handler = async ({ job, progress }) => {
    const s = await openGuardedSession(job.userId, job.id, { jobType: "sync_groups", ownListingIds: [], enabledGroupFbIds: [] });
    try {
        await progress({ step: "open", percent: 15, message: "Opening your groups on Facebook…" });
        await s.goto(URLS.groupsJoins);

        const readLinks = () =>
            s.page.$$eval('[role="main"] a[href*="/groups/"]', (as) =>
                as.map((a) => ({ href: (a as HTMLAnchorElement).href, text: (a as HTMLElement).innerText || a.getAttribute("aria-label") || "" }))
            ) as Promise<RawLink[]>;

        let seen = 0;
        let stable = 0;
        for (let i = 0; i < MAX_SCROLLS && stable < STABLE_ROUNDS; i++) {
            const count = parseGroupLinks(await readLinks()).length;
            stable = count === seen ? stable + 1 : 0;
            seen = count;
            await progress({ step: "scroll", percent: Math.min(80, 20 + i * 2), message: `Reading your groups… ${count} found` });
            await s.page.mouse.wheel(0, 1800 + Math.random() * 800);
            await humanPause(1200, 2200);
            s.guard.check();
        }
        await s.assertSession();

        const found = parseGroupLinks(await readLinks());
        const previous = await db.fbGroup.count({ where: { userId: job.userId, status: "active" } });
        if (found.length === 0 && previous > 0) {
            // Most likely Facebook changed the page, not that the user left every group.
            const shot = await s.shot("sync-empty");
            throw new JobError("Couldn't read your groups: Facebook may have changed the page. Nothing was changed. Try again later.", `sync_groups: 0 groups parsed, ${previous} active before; shot=${shot ?? "local"}`);
        }

        await progress({ step: "save", percent: 90, message: `Saving ${found.length} groups…` });
        const now = new Date();
        for (const g of found) {
            await db.fbGroup.upsert({
                where: { userId_fbId: { userId: job.userId, fbId: g.fbId } },
                create: { userId: job.userId, fbId: g.fbId, name: g.name, url: g.url },
                update: { name: g.name, url: g.url, status: "active", updatedAt: now },
            });
        }
        const left = await db.fbGroup.updateMany({
            where: { userId: job.userId, status: "active", fbId: { notIn: found.map((g) => g.fbId) } },
            data: { status: "left", enabled: false },
        });

        const message = found.length === 0
            ? "No groups found. Join groups on Facebook, then click Sync groups."
            : `Found ${found.length} groups${left.count ? `, ${left.count} you left were disabled` : ""}.`;
        return { message, result: { found: found.length, left: left.count } };
    } finally {
        await s.close();
    }
};
