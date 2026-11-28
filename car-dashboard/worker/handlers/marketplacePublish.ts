import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import { PAYLOAD_SCHEMAS } from "@/lib/facebook/jobs";
import { missingRequired, toMarketplaceFields, type MarketplaceField } from "@/lib/facebook/marketplaceMapping";
import { db } from "../db";
import { JobError, TransientError } from "../errors";
import { humanPause, openGuardedSession, type GuardedSession } from "../accountSession";
import { PHOTO_INPUT, PUBLISHED_TEXT, PUBLISH_REFUSED_TEXT, URLS, VEHICLE_FORM } from "../selectors";
import type { GuardContext } from "../urlGuard";
import { FormDriver } from "../marketplace/form";
import { findMatchingListing, listingIdFromHref, type SellingListing } from "../marketplace/match";
import { extractSellingListings } from "../marketplace/selling";
import type { Handler } from "./types";

// Publishes one FbCar as a Marketplace "Vehicle for sale" listing.
// Steps: Opening form → Uploading photos (n/N) → Filling fields → Publishing →
// Getting link → Done. Idempotent: if any earlier attempt for this car got as
// far as clicking Publish, "Your listings" is checked first and a matching
// listing (title + price) is linked instead of publishing twice.

type MutableCtx = GuardContext & { allowNewListing: boolean };

async function readSellingListings(s: GuardedSession): Promise<SellingListing[]> {
    await s.goto(URLS.selling);
    await humanPause(1500, 2500);
    return extractSellingListings(s.page);
}

export const marketplacePublish: Handler = async ({ job, progress }) => {
    const { carId } = PAYLOAD_SCHEMAS.marketplace_publish.parse(job.payload);
    const car = await db.fbCar.findFirst({ where: { id: carId, userId: job.userId }, include: { photos: { orderBy: { order: "asc" } } } });
    if (!car) throw new JobError("Car not found.");

    const fields = toMarketplaceFields({ ...car, photoCount: car.photos.length });
    const missing = missingRequired(fields);
    if (missing.length) throw new JobError(`Fill in ${missing.map((f) => f.label).join(", ")} on the car first, then publish again.`);
    const value = (key: MarketplaceField["key"]) => fields.find((f) => f.key === key)?.value ?? "";

    const ctx: MutableCtx = { jobType: "marketplace_publish", ownListingIds: [], enabledGroupFbIds: [], allowNewListing: false };
    const s = await openGuardedSession(job.userId, job.id, ctx);
    const tmp = mkdtempSync(join(tmpdir(), "fbbot-"));

    const markListed = async (listingId: string, message: string) => {
        const url = URLS.item(listingId);
        await db.fbCar.update({ where: { id: car.id }, data: { marketplaceListingId: listingId, marketplaceUrl: url, status: "listed", listedAt: new Date() } });
        const shot = await s.shot("published");
        return { message, result: { listingId, url, clickedPublish: true } as Prisma.InputJsonValue, screenshotUrl: shot };
    };

    try {
        // ---- Idempotency check ------------------------------------------------
        const clickedBefore = await db.fbJob.count({
            where: { userId: job.userId, type: "marketplace_publish", payload: { path: ["carId"], equals: car.id }, result: { path: ["clickedPublish"], equals: true } },
        });
        if (clickedBefore > 0) {
            await progress({ step: "check", percent: 8, message: "Checking Your listings so the car isn't published twice…" });
            const existing = findMatchingListing(await readSellingListings(s), car);
            if (existing) return await markListed(existing, "Found the listing created earlier and linked it. Nothing was published twice.");
        }

        // ---- Opening form -----------------------------------------------------
        await progress({ step: "open", percent: 12, message: "Opening the Marketplace vehicle form…" });
        await s.goto(URLS.vehicleCreate);
        const form = new FormDriver(s.page, { userId: job.userId, jobId: job.id });

        // ---- Uploading photos, one by one -------------------------------------
        const input = s.page.locator(PHOTO_INPUT).first();
        await input.waitFor({ state: "attached", timeout: 20_000 }).catch(() => {
            throw new TransientError("The photo upload field didn't appear. Facebook may be slow — the bot will retry.");
        });
        for (let i = 0; i < car.photos.length; i++) {
            await progress({ step: "photos", percent: 15 + Math.round((i / car.photos.length) * 30), message: `Uploading photos (${i + 1}/${car.photos.length})…` });
            const res = await fetch(car.photos[i].blobUrl);
            if (!res.ok) throw new JobError(`Couldn't download photo ${i + 1}. Re-upload it on the car and publish again.`, `photo ${car.photos[i].id}: HTTP ${res.status}`);
            const file = join(tmp, `photo-${String(i + 1).padStart(2, "0")}.jpg`);
            writeFileSync(file, Buffer.from(await res.arrayBuffer()));
            await input.setInputFiles(file);
            await humanPause(1200, 2200);
            s.guard.check();
        }

        // ---- Filling fields (form order; later fields render after Type/Year) --
        await progress({ step: "fields", percent: 50, message: "Filling in the fields…" });
        const F = VEHICLE_FORM;
        const failed: string[] = [];
        const requiredFailed: string[] = [];
        const run = async (label: string, required: boolean, fn: () => Promise<boolean>) => {
            let ok = false;
            try {
                ok = await fn();
            } catch (e) {
                console.warn(`[worker] field ${label} failed`, e);
            }
            if (!ok) (required ? requiredFailed : failed).push(label);
            s.guard.check();
        };
        await run(F.vehicleType.label, true, () => form.fillCombo(F.vehicleType, "Car/Truck"));
        await run(F.year.label, true, () => form.fillCombo(F.year, value("year")));
        await run(F.make.label, true, () => form.fillCombo(F.make, value("make")));
        await run(F.model.label, true, () => form.fillText(F.model, value("model")));
        await run(F.mileage.label, true, () => form.fillText(F.mileage, value("mileage")));
        await run(F.price.label, true, () => form.fillText(F.price, value("price")));
        // Facebook pre-fills the location from the profile; ours is best effort.
        await run(F.location.label, false, () => form.fillCombo(F.location, value("location"), { firstIfNoMatch: true }));
        await progress({ step: "fields", percent: 62, message: "Filling in the details…" });
        await run(F.bodyStyle.label, false, () => form.fillCombo(F.bodyStyle, value("bodyStyle")));
        await run(F.exteriorColor.label, false, () => form.fillCombo(F.exteriorColor, value("exteriorColor")));
        await run(F.interiorColor.label, false, () => form.fillCombo(F.interiorColor, value("interiorColor")));
        await run(F.vehicleCondition.label, false, () => form.fillCombo(F.vehicleCondition, value("vehicleCondition")));
        await run(F.fuelType.label, false, () => form.fillCombo(F.fuelType, value("fuelType")));
        await run(F.transmission.label, false, () => form.fillCombo(F.transmission, value("transmission")));
        // A legal statement: only checked when the user chose "clean" on the car.
        if (car.titleStatus === "clean") await run(F.cleanTitle.label, false, () => form.check(F.cleanTitle));
        await run(F.description.label, true, () => form.fillText(F.description, value("description")));

        if (requiredFailed.length) {
            const shot = await s.shot("form-failed");
            throw new JobError(
                `Couldn't fill ${requiredFailed.join(", ")} in the Facebook form. Nothing was published. Try again; if it repeats, Facebook changed the form.`,
                `required fields failed: ${requiredFailed.join(", ")}; optional failed: ${failed.join(", ")}; shot=${shot ?? "local"}`
            );
        }

        // ---- Publishing -------------------------------------------------------
        await progress({ step: "publish", percent: 78, message: "Publishing…" });
        if (await form.click(F.next, 5000)) await humanPause(1500, 2500);
        // From here the outcome may be unknown: mark it so any retry checks Your listings first.
        await db.fbJob.update({ where: { id: job.id }, data: { result: { clickedPublish: true } } });
        ctx.allowNewListing = true;
        if (!(await form.click(F.publish, 10_000))) {
            await db.fbJob.update({ where: { id: job.id }, data: { result: { clickedPublish: false } } });
            const shot = await s.shot("no-publish-button");
            throw new JobError("Couldn't find the Publish button. Nothing was published. Try again.", `publish button not found; shot=${shot ?? "local"}`);
        }

        // Wait for Facebook to leave the form or confirm the listing.
        const deadline = Date.now() + 60_000;
        let confirmed = false;
        while (Date.now() < deadline) {
            await s.page.waitForTimeout(1500);
            s.guard.check();
            if (!/\/marketplace\/create\//.test(s.page.url())) {
                confirmed = true;
                break;
            }
            const text = (await s.page.locator('[role="dialog"], [role="alert"], h1, h2, [role="heading"]').allInnerTexts().catch(() => [] as string[])).join("\n");
            if (PUBLISH_REFUSED_TEXT.some((re) => re.test(text))) {
                const shot = await s.shot("refused");
                await db.fbJob.update({ where: { id: job.id }, data: { result: { clickedPublish: false } } });
                throw new JobError("Facebook didn't accept this listing. See the screenshot, fix the car and try again.", `refused: ${text.slice(0, 300)}; shot=${shot ?? "local"}`);
            }
            if (PUBLISHED_TEXT.some((re) => re.test(text))) {
                confirmed = true;
                break;
            }
        }
        await s.assertSession();

        // ---- Getting link -----------------------------------------------------
        await progress({ step: "link", percent: 90, message: "Getting the listing link…" });
        let listingId = listingIdFromHref(s.page.url());
        for (let attempt = 0; !listingId && attempt < 3; attempt++) {
            if (attempt) await humanPause(4000, 6000); // the new listing can take a moment to appear
            listingId = findMatchingListing(await readSellingListings(s), car);
        }
        if (!listingId) {
            const shot = await s.shot("no-link");
            throw new JobError(
                confirmed
                    ? "Facebook took the listing, but the link isn't visible yet. Click Publish again in a few minutes: the bot will find it and link it without publishing twice."
                    : "Facebook didn't confirm the listing. Click Publish again: the bot first checks Your listings, so it won't be published twice.",
                `listing not found after publish (confirmed=${confirmed}); shot=${shot ?? "local"}`
            );
        }
        const healed = form.healed.length ? ` Selector healed: ${form.healed.join(", ")}.` : "";
        const skipped = failed.length ? ` Not filled: ${failed.join(", ")}.` : "";
        return await markListed(listingId, `Published on Marketplace.${skipped}${healed}`);
    } catch (e) {
        await db.fbCar.updateMany({ where: { id: car.id, status: "publishing" }, data: { status: "draft" } });
        throw e;
    } finally {
        rmSync(tmp, { recursive: true, force: true });
        await s.close();
    }
};
