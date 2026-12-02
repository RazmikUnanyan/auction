import { prisma as db } from "@/lib/prisma";
import { JobError } from "../errors";
import { humanPause, openGuardedSession } from "../accountSession";
import { extractSellingListings } from "../marketplace/selling";
import { URLS } from "../selectors";
import { planListingLinks } from "@/lib/facebook/listingLink";
import { SHAREABLE_STATUSES } from "@/lib/facebook/shareRules";
import type { Handler } from "./types";

// "Find listings" (read-only): opens marketplace/you/selling, scrolls the
// seller's own listings, matches them to the cars of My Cars by title (year +
// make + model) and checks the listing link of every published car: a missing
// link is saved, a wrong one (not this car's listing) is replaced, a right one
// is kept. Group posts link to it. Nothing on Facebook is clicked or changed.
// The rules are in planListingLinks (lib/facebook/listingLink.ts, unit-tested).

const MAX_SCROLLS = 25;
const STABLE_ROUNDS = 2;

export const findListings: Handler = async ({ job, progress }) => {
    const cars = await db.car.findMany({ where: { userId: job.userId }, select: { id: true, year: true, make: true, model: true, status: true, fbListingId: true } });
    const published = cars.filter((c) => (SHAREABLE_STATUSES as readonly string[]).includes(c.status));
    if (!published.length) return { message: "No published cars to check.", result: { found: 0, changed: 0 } };

    const s = await openGuardedSession(job.userId, job.id, { jobType: "find_listings", ownListingIds: [], enabledGroupFbIds: [] });
    try {
        await progress({ step: "open", percent: 15, message: "Opening Your listings on Marketplace…" });
        await s.goto(URLS.selling);
        await humanPause(1500, 2500);
        await s.assertSession();

        let seen = -1;
        let stable = 0;
        for (let i = 0; i < MAX_SCROLLS && stable < STABLE_ROUNDS; i++) {
            const count = (await extractSellingListings(s.page)).length;
            stable = count === seen ? stable + 1 : 0;
            seen = count;
            await progress({ step: "scroll", percent: Math.min(75, 20 + i * 3), message: `Reading your listings… ${count} found` });
            await s.page.mouse.wheel(0, 1600 + Math.random() * 600);
            await humanPause(1000, 1800);
            s.guard.check();
        }

        const listings = await extractSellingListings(s.page);
        if (!listings.length) {
            const shot = await s.shot("selling-empty");
            throw new JobError("Couldn't find any listings on Your listings. Nothing was changed.", `find_listings: 0 listings parsed; shot=${shot ?? "local"}`);
        }

        await progress({ step: "match", percent: 85, message: `Matching ${listings.length} listings to your cars…` });
        const plan = planListingLinks(listings, cars);
        let added = 0;
        let fixed = 0;
        for (const c of plan.changes) {
            // Only if the link is still what was checked: the extension may have saved one meanwhile.
            const r = await db.car.updateMany({ where: { id: c.carId, userId: job.userId, fbListingId: c.previous }, data: { fbListingId: c.listingId } });
            if (r.count) {
                if (c.previous) fixed++;
                else added++;
            }
        }
        const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
        const parts = [
            added ? `${plural(added, "link", "links")} found and saved` : "",
            fixed ? `${plural(fixed, "wrong link", "wrong links")} fixed` : "",
            plan.verified.length ? `${plural(plan.verified.length, "link", "links")} checked and correct` : "",
            plan.unsure.length ? `${plural(plan.unsure.length, "car", "cars")} not found unambiguously, left as is` : "",
        ].filter(Boolean);
        const message = `Read ${plural(listings.length, "listing", "listings")}: ${parts.join("; ") || "nothing to change"}.`;
        return {
            message,
            result: { found: listings.length, added, fixed, verified: plan.verified.length, unsure: plan.unsure.length, changes: plan.changes },
        };
    } finally {
        await s.close();
    }
};
