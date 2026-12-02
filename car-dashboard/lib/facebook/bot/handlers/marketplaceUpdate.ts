import type { Locator, Page } from "playwright-core";
import { PAYLOAD_SCHEMAS } from "@/lib/facebook/jobs";
import { prisma as db } from "@/lib/prisma";
import { JobError } from "../errors";
import { humanPause, openGuardedSession } from "../accountSession";
import { LISTING_ACTIONS, URLS } from "../selectors";
import { healSelector } from "../marketplace/heal";
import type { Handler } from "./types";

// Changes a Marketplace listing this app created (its id is on the car):
// mark_sold — "Mark as sold" on the listing page; delete — "Delete listing".
// Only the listing's own page is reachable (URL guard: ownListingIds).

async function visibleButton(page: Page, names: readonly RegExp[], timeoutMs: number): Promise<Locator | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        for (const re of names) {
            const loc = page.getByRole("button", { name: re }).first();
            if (await loc.isVisible().catch(() => false)) return loc;
        }
        await page.waitForTimeout(400);
    }
    return null;
}

async function textMatches(page: Page, patterns: readonly RegExp[]): Promise<boolean> {
    const text = (await page.locator('[role="main"], [role="dialog"]').allInnerTexts().catch(() => [] as string[])).join("\n");
    return patterns.some((re) => re.test(text));
}

export const marketplaceUpdate: Handler = async ({ job, progress }) => {
    const { carId, action } = PAYLOAD_SCHEMAS.marketplace_update.parse(job.payload);
    const car = await db.fbCar.findFirst({ where: { id: carId, userId: job.userId } });
    if (!car?.marketplaceListingId) throw new JobError("This car has no Marketplace listing created by the app.");
    const listingId = car.marketplaceListingId;

    const s = await openGuardedSession(job.userId, job.id, { jobType: "marketplace_update", ownListingIds: [listingId], enabledGroupFbIds: [] });
    try {
        await progress({ step: "open", percent: 20, message: "Opening the listing…" });
        await s.goto(URLS.item(listingId));

        if (action === "mark_sold") {
            if (await textMatches(s.page, LISTING_ACTIONS.sold)) {
                return { message: "The listing was already marked as sold on Facebook.", result: { listingId, action }, screenshotUrl: await s.shot("already-sold") };
            }
            await progress({ step: "mark", percent: 55, message: "Marking as sold…" });
            const button = (await visibleButton(s.page, LISTING_ACTIONS.markSold, 12_000)) ?? (await healSelector(s.page, LISTING_ACTIONS.markSoldStep, { userId: job.userId, jobId: job.id }));
            if (!button) {
                const shot = await s.shot("no-mark-sold");
                throw new JobError("Couldn't find “Mark as sold” on the listing. Mark it on Facebook yourself.", `mark sold button not found; shot=${shot ?? "local"}`);
            }
            await button.click();
            await humanPause(1500, 2500);
            // Follow-up dialogs ("Who bought it?", confirmation): skip or confirm, at most three.
            for (let i = 0; i < 3; i++) {
                s.guard.check();
                const dialog = s.page.locator('[role="dialog"]').last();
                if (!(await dialog.isVisible().catch(() => false))) break;
                let clicked = false;
                for (const re of LISTING_ACTIONS.confirm) {
                    const b = dialog.getByRole("button", { name: re }).first();
                    if (await b.isVisible().catch(() => false)) {
                        await b.click();
                        clicked = true;
                        await humanPause(1200, 2000);
                        break;
                    }
                }
                if (!clicked) break;
            }
            await s.assertSession();
            const shot = await s.shot("sold");
            return { message: "Marked as sold on Facebook.", result: { listingId, action }, screenshotUrl: shot };
        }

        // delete
        await progress({ step: "delete", percent: 55, message: "Deleting the listing…" });
        let del = await visibleButton(s.page, LISTING_ACTIONS.delete, 4000);
        if (!del) {
            const more = await visibleButton(s.page, LISTING_ACTIONS.more, 6000);
            if (more) {
                await more.click();
                await humanPause(800, 1400);
                for (const re of LISTING_ACTIONS.delete) {
                    const item = s.page.getByRole("menuitem", { name: re }).first();
                    if (await item.isVisible().catch(() => false)) {
                        del = item;
                        break;
                    }
                }
            }
        }
        if (!del) {
            const shot = await s.shot("no-delete");
            throw new JobError("Couldn't find “Delete listing”. Delete it on Facebook yourself.", `delete button not found; shot=${shot ?? "local"}`);
        }
        await del.click();
        await humanPause(1000, 1800);
        const confirm = s.page.locator('[role="dialog"]').last();
        for (const re of LISTING_ACTIONS.delete) {
            const b = confirm.getByRole("button", { name: re }).first();
            if (await b.isVisible().catch(() => false)) {
                await b.click();
                break;
            }
        }
        await humanPause(2000, 3000);
        s.guard.check();
        await db.fbCar.update({ where: { id: car.id }, data: { marketplaceListingId: null, marketplaceUrl: null, status: car.status === "sold" ? "sold" : "draft" } });
        return { message: "Deleted the listing on Facebook.", result: { listingId, action }, screenshotUrl: await s.shot("deleted") };
    } finally {
        await s.close();
    }
};
