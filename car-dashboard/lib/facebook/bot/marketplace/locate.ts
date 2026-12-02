import type { Page } from "playwright-core";
import type { FormStep } from "../selectors";

// Primary field lookup by visible label text (no DB, no AI): tested against
// the HTML fixtures in lib/facebook/bot/fixtures/.

export const MARK = "data-fbbot";

// In-page lookup by visible label; marks the element so Playwright can act on it
// with real input events. Returns false if nothing matched.
export async function markByLabel(page: Page, step: FormStep, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const found = await page
            .evaluate(
                ({ kind, label, mark, id }) => {
                    const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
                    const target = norm(label);
                    const visible = (el: Element) => {
                        const r = (el as HTMLElement).getBoundingClientRect();
                        return r.width > 0 && r.height > 0;
                    };
                    let el: Element | null = null;
                    if (kind === "text") {
                        const span = Array.from(document.querySelectorAll("label span")).find((s) => {
                            const t = norm(s.textContent);
                            return t === target || t.startsWith(target);
                        });
                        el = span?.closest("label")?.querySelector('input, textarea, [contenteditable="true"]') ?? null;
                    } else if (kind === "combo") {
                        el = Array.from(document.querySelectorAll('label[role="combobox"], [role="combobox"]')).find((c) => visible(c) && norm(c.textContent).includes(target)) ?? null;
                    } else if (kind === "checkbox") {
                        el =
                            Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]')).find((c) => {
                                const ids = (c.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
                                const text = norm(c.getAttribute("aria-label")) + " " + ids.map((i) => norm(document.getElementById(i)?.textContent)).join(" ") + " " + norm(c.closest("label")?.textContent);
                                return text.includes(target);
                            }) ?? null;
                    } else {
                        el =
                            Array.from(document.querySelectorAll('[role="button"], button')).find((b) => {
                                if (!visible(b) || b.getAttribute("aria-disabled") === "true") return false;
                                return norm(b.getAttribute("aria-label")) === target || norm(b.textContent) === target;
                            }) ?? null;
                    }
                    document.querySelectorAll(`[${mark}="${id}"]`).forEach((x) => x.removeAttribute(mark));
                    if (!el) return false;
                    el.setAttribute(mark, id);
                    return true;
                },
                { kind: step.kind, label: step.label, mark: MARK, id: step.step }
            )
            .catch(() => false);
        if (found) return true;
        await page.waitForTimeout(250);
    }
    return false;
}
