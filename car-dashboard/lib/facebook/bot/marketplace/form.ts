import type { Locator, Page } from "playwright-core";
import { prisma as db } from "@/lib/prisma";
import { humanPause } from "../accountSession";
import { DROPDOWN_OPTION, type FormStep } from "../selectors";
import { bestOptionIndex } from "./match";
import { healSelector } from "./heal";
import { MARK, markByLabel } from "./locate";

// Drives Facebook's form fields. Each field is found the extension's way
// (visible label text, see selectors.ts); if that fails, a stored healed
// locator (FbSelectorOverride) is tried for free; only then one AI heal call.

async function uniqueVisible(loc: Locator): Promise<Locator | null> {
    try {
        if ((await loc.count()) !== 1) return null;
        return (await loc.isVisible()) ? loc : null;
    } catch {
        return null;
    }
}

export class FormDriver {
    heals = 0;
    readonly healed: string[] = [];
    constructor(
        private readonly page: Page,
        private readonly ctx: { userId: string; jobId: string }
    ) {}

    // primary → stored override → AI heal (≤ 3 per job, daily cap).
    async locate(step: FormStep, timeoutMs = 8000): Promise<Locator | null> {
        if (await markByLabel(this.page, step, timeoutMs)) return this.page.locator(`[${MARK}="${step.step}"]`).first();

        const override = await db.fbSelectorOverride.findUnique({ where: { step: step.step } });
        if (override) {
            const loc = await uniqueVisible(this.page.getByRole(override.role as FormStep["role"], { name: override.name, exact: true }));
            if (loc) {
                await db.fbSelectorOverride.update({ where: { id: override.id }, data: { hits: { increment: 1 } } }).catch(() => undefined);
                return loc;
            }
        }

        if (this.heals >= 3) return null;
        this.heals++;
        const healed = await healSelector(this.page, step, this.ctx);
        if (healed) this.healed.push(step.label);
        return healed;
    }

    async fillText(step: FormStep, value: string): Promise<boolean> {
        if (!value) return true;
        const loc = await this.locate(step);
        if (!loc) return false;
        await loc.click();
        await loc.fill(value);
        await humanPause(250, 600);
        return true;
    }

    // Opens the dropdown, types to filter when it has an input, picks the best option.
    async fillCombo(step: FormStep, value: string, opts: { firstIfNoMatch?: boolean } = {}): Promise<boolean> {
        if (!value) return true;
        const loc = await this.locate(step);
        if (!loc) return false;
        await loc.click();
        await humanPause(300, 600);
        const input = (await loc.evaluate((el) => el.tagName === "INPUT")) ? loc : loc.locator("input").first();
        if ((await input.count()) > 0) {
            await input.fill(value).catch(() => undefined);
            await humanPause(600, 1000);
        }
        const options = this.page.locator(DROPDOWN_OPTION);
        await options.first().waitFor({ state: "visible", timeout: 5000 }).catch(() => undefined);
        const texts = await options.allInnerTexts().catch(() => [] as string[]);
        let idx = bestOptionIndex(texts, value);
        if (idx < 0 && opts.firstIfNoMatch && texts.length) idx = 0;
        if (idx < 0) {
            await this.page.keyboard.press("Escape");
            return false;
        }
        await options.nth(idx).click();
        await humanPause(300, 700);
        return true;
    }

    async check(step: FormStep): Promise<boolean> {
        const loc = await this.locate(step, 4000);
        if (!loc) return false;
        const checked = await loc.evaluate((el) => (el instanceof HTMLInputElement ? el.checked : el.getAttribute("aria-checked") === "true"));
        if (!checked) await loc.click();
        await humanPause(200, 400);
        return true;
    }

    async click(step: FormStep, timeoutMs = 8000): Promise<boolean> {
        const loc = await this.locate(step, timeoutMs);
        if (!loc) return false;
        await loc.click();
        return true;
    }
}
