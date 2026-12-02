import type { Locator, Page } from "playwright-core";
import { PAYLOAD_SCHEMAS } from "@/lib/facebook/jobs";
import { buildGroupPostText } from "@/lib/facebook/groupPostText";
import { listingUrl } from "@/lib/facebook/shareRules";
import { prisma as db } from "@/lib/prisma";
import { JobError, TransientError } from "../errors";
import { humanPause, openGuardedSession } from "../accountSession";
import { GROUP_COMPOSER, GROUP_PENDING_TEXT, GROUP_POST_BUTTON, URLS } from "../selectors";
import { healSelector } from "../marketplace/heal";
import { groupIdFromHref } from "../groupsParse";
import type { Handler } from "./types";

// Shares one published car from My Cars (Car) to one group: open the group → open the composer →
// type the description and the Marketplace link → Post. Never retried after
// the Post click (a retry could post twice): any error from there on is final.

async function firstVisible(candidates: Locator[], timeoutMs: number): Promise<Locator | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        for (const c of candidates) {
            const loc = c.first();
            if (await loc.isVisible().catch(() => false)) return loc;
        }
        await new Promise((r) => setTimeout(r, 400));
    }
    return null;
}

async function openComposer(page: Page, ctx: { userId: string; jobId: string }): Promise<Locator | null> {
    const opener =
        (await firstVisible(GROUP_COMPOSER.openTexts.map((re) => page.getByRole("button", { name: re })), 12_000)) ??
        (await healSelector(page, GROUP_COMPOSER.openStep, ctx));
    if (!opener) return null;
    await opener.click();
    await humanPause(1200, 2000);
    return firstVisible([page.locator('[role="dialog"] [role="textbox"][contenteditable="true"]'), page.locator('[role="dialog"] [contenteditable="true"]')], 10_000);
}

export const groupPost: Handler = async ({ job, progress }) => {
    const { carId, groupId } = PAYLOAD_SCHEMAS.group_post.parse(job.payload);
    const [car, group] = await Promise.all([
        db.car.findFirst({
            where: { id: carId, userId: job.userId },
            select: { id: true, year: true, make: true, model: true, trim: true, price: true, vin: true, mileage: true, aiTitleStatus: true, aiTargetPrice: true, description: true, fbListingId: true },
        }),
        db.fbGroup.findFirst({ where: { id: groupId, userId: job.userId } }),
    ]);
    if (!car || !group) throw new JobError("The car or the group was removed.");
    if ((job.result as { clickedPost?: boolean } | null)?.clickedPost) {
        throw new JobError("An earlier attempt may already have posted this car. Not posting again.");
    }

    if (!car.fbListingId) throw new JobError("The car is not listed on Marketplace yet.");
    // Price: the latest one read from Facebook, else the target price from the analysis.
    const fbPrice = await db.fbPriceSnapshot.findFirst({ where: { carId: car.id, userId: job.userId }, orderBy: { observedAt: "desc" }, select: { price: true } });
    const price = fbPrice?.price ?? (car.aiTargetPrice ? Math.round(car.aiTargetPrice) : null);
    const text = buildGroupPostText({
        header: { year: car.year ?? "", make: car.make ?? "", model: car.model ?? "", trim: car.trim ?? "", price: price !== null ? String(price) : (car.price ?? ""), vin: car.vin ?? "", mileage: car.mileage ?? "" },
        titleStatus: car.aiTitleStatus,
        description: car.description,
        listingUrl: listingUrl(car.fbListingId),
    });
    // The group's own address may use a slug instead of the id; both are allowed.
    const slug = groupIdFromHref(group.url);
    const ctx = { jobType: "group_post" as const, ownListingIds: [], enabledGroupFbIds: [group.fbId, ...(slug && slug !== group.fbId ? [slug] : [])] };
    const s = await openGuardedSession(job.userId, job.id, ctx);
    let clicked = false;
    try {
        await progress({ step: "open", percent: 15, message: `Opening ${group.name}…` });
        await s.goto(URLS.group(group.fbId));

        await progress({ step: "compose", percent: 40, message: "Writing the post…" });
        const box = await openComposer(s.page, { userId: job.userId, jobId: job.id });
        s.guard.check();
        if (!box) {
            const shot = await s.shot("no-composer");
            await db.fbGroup.update({ where: { id: group.id }, data: { canPost: false } });
            throw new JobError("This group doesn't let you write posts (or Facebook changed the page). The group was skipped.", `composer not found; shot=${shot ?? "local"}`);
        }
        await box.click();
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
            if (lines[i]) await s.page.keyboard.insertText(lines[i]);
            if (i < lines.length - 1) await s.page.keyboard.press("Shift+Enter");
            await humanPause(60, 160);
        }
        // Let Facebook load the link preview card.
        await humanPause(3500, 5000);

        const dialog = s.page.locator('[role="dialog"]').filter({ has: s.page.locator('[contenteditable="true"]') }).last();
        const postButton = await firstVisible(GROUP_POST_BUTTON.map((re) => dialog.getByRole("button", { name: re, exact: false })), 8000);
        if (!postButton || (await postButton.getAttribute("aria-disabled")) === "true") {
            const shot = await s.shot("no-post-button");
            throw new JobError("Couldn't find the Post button. Nothing was posted.", `post button not found; shot=${shot ?? "local"}`);
        }

        await progress({ step: "post", percent: 75, message: "Posting…" });
        await db.fbJob.update({ where: { id: job.id }, data: { result: { clickedPost: true } } });
        clicked = true;
        await postButton.click();

        // Wait for the composer to close.
        await dialog.waitFor({ state: "hidden", timeout: 45_000 }).catch(() => undefined);
        await humanPause(1500, 2500);
        await s.assertSession();
        const pageText = await s.page.locator('[role="dialog"], [role="alert"], [role="status"]').allInnerTexts().catch(() => [] as string[]);
        const pending = GROUP_PENDING_TEXT.some((re) => re.test(pageText.join("\n")));
        const shot = await s.shot(pending ? "pending" : "posted");

        await db.$transaction([
            db.fbPost.create({ data: { userId: job.userId, carId: car.id, groupId: group.id, jobId: job.id, status: pending ? "pending_moderation" : "published", screenshotUrl: shot } }),
            db.fbGroup.update({ where: { id: group.id }, data: { lastPostedAt: new Date(), canPost: true } }),
        ]);
        return {
            message: pending ? `Sent to ${group.name}; waiting for the admins' approval.` : `Shared to ${group.name}.`,
            result: { clickedPost: true, pending },
            screenshotUrl: shot,
        };
    } catch (e) {
        // After the click a retry could post twice: make every error final.
        if (clicked && e instanceof TransientError) throw new JobError("Facebook didn't confirm the post. Check the group before sharing again.", e.message);
        if (clicked && !(e instanceof JobError)) throw new JobError("Facebook didn't confirm the post. Check the group before sharing again.", e instanceof Error ? e.message : String(e));
        throw e;
    } finally {
        await s.close();
    }
};
