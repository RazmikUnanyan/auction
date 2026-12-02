import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { DROPDOWN_OPTION, GROUP_COMPOSER, GROUP_PENDING_TEXT, GROUP_POST_BUTTON, PHOTO_INPUT, VEHICLE_FORM } from "../selectors";
import { MARK, markByLabel } from "../marketplace/locate";
import { extractSellingListings } from "../marketplace/selling";
import { bestOptionIndex, findMatchingListing } from "../marketplace/match";

// Selector tests against sanitized Facebook page snapshots (lib/facebook/bot/fixtures).
// When Facebook changes a page, refresh the fixture: the failing test shows
// which selector broke.

const fixture = (name: string) => readFileSync(join(__dirname, "..", "fixtures", name), "utf8");

let browser: Browser;
let page: Page;
beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
}, 30_000);
afterAll(async () => {
    await browser?.close();
});

describe("vehicle form fixture", () => {
    it("every form step resolves to exactly one element", async () => {
        await page.setContent(fixture("vehicle-form.html"));
        const steps = Object.values(VEHICLE_FORM).filter((s) => s.step !== "vf.publish");
        for (const step of steps) {
            expect(await markByLabel(page, step, 500), step.label).toBe(true);
            expect(await page.locator(`[${MARK}="${step.step}"]`).count(), step.label).toBe(1);
        }
        expect(await page.locator(PHOTO_INPUT).count()).toBe(1);
    });

    it("text fields map to the right input", async () => {
        await page.setContent(fixture("vehicle-form.html"));
        await markByLabel(page, VEHICLE_FORM.price, 500);
        await page.locator(`[${MARK}="vf.price"]`).fill("12500");
        expect(await page.locator(`[${MARK}="vf.price"]`).inputValue()).toBe("12500");
        await markByLabel(page, VEHICLE_FORM.description, 500);
        expect(await page.locator(`[${MARK}="vf.description"]`).evaluate((el) => el.tagName)).toBe("TEXTAREA");
        await markByLabel(page, VEHICLE_FORM.model, 500);
        expect(await page.locator(`[${MARK}="vf.model"]`).getAttribute("dir")).toBe("ltr");
    });

    it("dropdown: open, read options, pick the best one", async () => {
        await page.setContent(fixture("vehicle-form.html"));
        await markByLabel(page, VEHICLE_FORM.bodyStyle, 500);
        const combo = page.locator(`[${MARK}="vf.bodyStyle"]`);
        await combo.click();
        const texts = await page.locator(DROPDOWN_OPTION).allInnerTexts();
        await page.locator(DROPDOWN_OPTION).nth(bestOptionIndex(texts, "SUV")).click();
        expect(await combo.getAttribute("data-value")).toBe("SUV");

        await markByLabel(page, VEHICLE_FORM.transmission, 500);
        const tr = page.locator(`[${MARK}="vf.transmission"]`);
        await tr.click();
        const trTexts = await page.locator(DROPDOWN_OPTION).allInnerTexts();
        await page.locator(DROPDOWN_OPTION).nth(bestOptionIndex(trTexts, "Automatic")).click();
        expect(await tr.getAttribute("data-value")).toBe("Automatic transmission");
    });

    it("clean-title checkbox is found by its label", async () => {
        await page.setContent(fixture("vehicle-form.html"));
        await markByLabel(page, VEHICLE_FORM.cleanTitle, 500);
        const cb = page.locator(`[${MARK}="vf.cleanTitle"]`);
        await cb.click();
        expect(await cb.getAttribute("aria-checked")).toBe("true");
    });

    it("the Publish button is not on the first form page", async () => {
        await page.setContent(fixture("vehicle-form.html"));
        expect(await markByLabel(page, VEHICLE_FORM.publish, 300)).toBe(false);
    });
});

describe("selling page fixture", () => {
    it("reads listing ids, titles and prices", async () => {
        await page.setContent(fixture("selling.html"));
        const listings = await extractSellingListings(page);
        expect(listings).toEqual([
            { listingId: "1111111111", title: "2013 Toyota Highlander", price: 12500 },
            { listingId: "2222222222", title: "2018 Ford Focus SE", price: 9000 },
        ]);
        expect(findMatchingListing(listings, { year: 2013, make: "Toyota", model: "Highlander", price: 12500 })).toBe("1111111111");
    });
});

describe("group composer fixture", () => {
    it("opens the composer, types, finds Post and detects moderation", async () => {
        await page.setContent(fixture("group.html"));
        const opener = GROUP_COMPOSER.openTexts.map((re) => page.getByRole("button", { name: re }));
        const visible = [];
        for (const o of opener) if (await o.first().isVisible().catch(() => false)) visible.push(o);
        expect(visible.length).toBeGreaterThan(0);
        await visible[0].first().click();

        const box = page.locator('[role="dialog"] [role="textbox"][contenteditable="true"]').first();
        await expect.poll(() => box.isVisible()).toBe(true);
        await box.click();
        await page.keyboard.insertText("2013 Toyota Highlander");
        await page.keyboard.press("Shift+Enter");
        await page.keyboard.insertText("https://www.facebook.com/marketplace/item/1/");

        const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('[contenteditable="true"]') }).last();
        const post = dialog.getByRole("button", { name: GROUP_POST_BUTTON[0] }).first();
        expect(await post.getAttribute("aria-disabled")).toBe("false");
        await post.click();
        await dialog.waitFor({ state: "hidden", timeout: 2000 });
        const text = (await page.locator('[role="dialog"], [role="alert"], [role="status"]').allInnerTexts()).join("\n");
        expect(GROUP_PENDING_TEXT.some((re) => re.test(text))).toBe(true);
    });
});
