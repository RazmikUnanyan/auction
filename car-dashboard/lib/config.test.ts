import { describe, expect, it } from "vitest";
import { checkTask, hostsInTask, isAllowedHost, startUrl } from "./config";
import { isActionTask } from "./agent";

describe("agent domain allowlist", () => {
    it("allows listed domains and their subdomains only", () => {
        expect(isAllowedHost("example.com")).toBe(true);
        expect(isAllowedHost("www.facebook.com")).toBe(true);
        expect(isAllowedHost("notfacebook.com")).toBe(false);
        expect(isAllowedHost("facebook.com.evil.io")).toBe(false);
    });
    it("finds sites in a task, as URLs or bare domains", () => {
        expect(hostsInTask("Открой example.com и верни заголовок")).toEqual(["example.com"]);
        expect(hostsInTask("go to https://www.facebook.com/marketplace then evil.io")).toEqual(["www.facebook.com", "evil.io"]);
        expect(startUrl("Open example.com and return the title")).toBe("https://example.com");
        expect(startUrl("open https://m.facebook.com/x please")).toBe("https://m.facebook.com/x");
    });
    it("refuses tasks without a site or with a site outside the list", () => {
        expect(checkTask("Open example.com and return the title")).toBeNull();
        expect(checkTask("return the weather")).toMatch(/Name the site/);
        expect(checkTask("open example.com then google.com")).toMatch(/google\.com/);
    });
});

describe("agent mode", () => {
    it("reads by default and acts only on explicit action verbs", () => {
        expect(isActionTask("Открой example.com и верни заголовок и первый абзац")).toBe(false);
        expect(isActionTask("Open example.com and tell me the title")).toBe(false);
        expect(isActionTask("Открой example.com и нажми на ссылку")).toBe(true);
        expect(isActionTask("open example.com, click More information")).toBe(true);
    });
});
