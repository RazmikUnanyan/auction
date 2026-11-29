import { db } from "../db";
import { JobError } from "../errors";
import { humanPause, openGuardedSession } from "../accountSession";
import { extractSellingListings } from "../marketplace/selling";
import { URLS } from "../selectors";
import { planListingLinks } from "@/lib/facebook/listingLink";
import { SHAREABLE_STATUSES } from "@/lib/facebook/shareRules";
import type { Handler } from "./types";

// "Find listings" (read-only): opens marketplace/you/selling, scrolls the
// seller's own listings, matches them to the cars of My Cars by title (year +
// make + model) and saves the listing id on published cars that have none, so
// group posts can link to the listing. Nothing on Facebook is clicked or changed;
// a link already saved on a car is never overwritten.

const MAX_SCROLLS = 25;
const STABLE_ROUNDS = 2;

export const findListings: Handler = async ({ job, progress }) => {
    const cars = await db.car.findMany({ where: { userId: job.userId }, select: { id: true, year: true, make: true, model: true, status: true, fbListingId: true } });
    const missing = cars.filter((c) => (SHAREABLE_STATUSES as readonly string[]).includes(c.status) && !c.fbListingId);
    if (!missing.length) return { message: "Every published car already has its listing link.", result: { found: 0, linked: 0 } };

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
        for (const l of plan.links) {
            // Only if still empty: the extension may have saved one meanwhile.
            await db.car.updateMany({ where: { id: l.carId, userId: job.userId, fbListingId: null }, data: { fbListingId: l.listingId } });
        }
        const left = missing.length - plan.links.length;
        const message = plan.links.length
            ? `Found ${plan.links.length} listing link${plan.links.length === 1 ? "" : "s"} and saved ${plan.links.length === 1 ? "it" : "them"} on the car${plan.links.length === 1 ? "" : "s"}.${left > 0 ? ` ${left} car${left === 1 ? "" : "s"} still without a link.` : ""}`
            : `Read ${listings.length} listings, but none matched a published car without a link${plan.ambiguous ? " (some matched more than one car)" : ""}.`;
        return { message, result: { found: listings.length, linked: plan.links.length, ambiguous: plan.ambiguous, carIds: plan.links.map((l) => l.carId) } };
    } finally {
        await s.close();
    }
};
