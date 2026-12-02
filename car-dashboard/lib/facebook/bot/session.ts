import type { BrowserContext, Page } from "playwright-core";
import { CHECKPOINT_TEXT, LOGGED_IN_COOKIE } from "./selectors";
import { classifyUrl, type GuardContext } from "./urlGuard";

export type SessionState = "logged_in" | "logged_out" | "checkpoint";

// Only the login/checkpoint classes are used here, which don't depend on the job.
const ANY: GuardContext = { jobType: "find_listings", ownListingIds: [], enabledGroupFbIds: [] };

// Reads the current state from the URL, a DOM text check and the cookie jar.
// Checkpoint wins over everything: it must be resolved by the human.
export async function detectSessionState(page: Page, context: BrowserContext): Promise<SessionState> {
    const cls = classifyUrl(page.url(), ANY);
    if (cls === "checkpoint") return "checkpoint";

    // Headings and dialogs only: feed posts on the home page may contain the
    // same words and must not be mistaken for a checkpoint.
    const texts = await page
        .locator('h1, h2, [role="heading"], [role="dialog"]')
        .allInnerTexts()
        .catch(() => [] as string[]);
    const headingText = texts.map((t) => t.slice(0, 300)).join("\n");
    if (CHECKPOINT_TEXT.some((re) => re.test(headingText))) return "checkpoint";

    if (cls === "login") return "logged_out";
    const cookies = await context.cookies("https://www.facebook.com");
    return cookies.some((c) => c.name === LOGGED_IN_COOKIE && c.value) ? "logged_in" : "logged_out";
}
