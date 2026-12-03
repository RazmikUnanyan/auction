import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, parseCity, regionForTimezone, SessionKeyError } from "@/lib/facebook/proxy";

describe("account secret encryption", () => {
    const saved = process.env.FB_SESSION_KEY;
    beforeEach(() => {
        process.env.FB_SESSION_KEY = randomBytes(32).toString("base64");
    });
    afterEach(() => {
        process.env.FB_SESSION_KEY = saved;
    });

    it("round-trips a proxy JSON", () => {
        const plain = JSON.stringify({ server: "proxy.example.net:8000", username: "u", password: "p@ss:wörd" });
        const box = encryptSecret(plain);
        expect(box).not.toContain("p@ss");
        expect(decryptSecret(box)).toBe(plain);
    });

    it("uses a new IV every time", () => {
        expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
    });

    it("accepts a hex key", () => {
        process.env.FB_SESSION_KEY = randomBytes(32).toString("hex");
        expect(decryptSecret(encryptSecret("x"))).toBe("x");
    });

    it("rejects a tampered value", () => {
        const box = encryptSecret("secret");
        const parts = box.split(".");
        const data = Buffer.from(parts[3], "base64url");
        data[0] ^= 1;
        parts[3] = data.toString("base64url");
        expect(() => decryptSecret(parts.join("."))).toThrow();
    });

    it("rejects another key", () => {
        const box = encryptSecret("secret");
        process.env.FB_SESSION_KEY = randomBytes(32).toString("base64");
        expect(() => decryptSecret(box)).toThrow();
    });

    it("explains a missing or short key", () => {
        delete process.env.FB_SESSION_KEY;
        expect(() => encryptSecret("x")).toThrow(SessionKeyError);
        process.env.FB_SESSION_KEY = randomBytes(16).toString("base64");
        expect(() => encryptSecret("x")).toThrow(/32 bytes/);
    });
});

describe("account network helpers", () => {
    it("picks the region nearest the time zone", () => {
        expect(regionForTimezone("America/Chicago")).toBe("us-east-1");
        expect(regionForTimezone("America/New_York")).toBe("us-east-1");
        expect(regionForTimezone("America/Los_Angeles")).toBe("us-west-2");
        expect(regionForTimezone("America/Denver")).toBe("us-west-2");
        expect(regionForTimezone("Europe/Berlin")).toBe("eu-central-1");
        expect(regionForTimezone("Nowhere/Else")).toBe("us-west-2");
        expect(regionForTimezone(null)).toBe("us-west-2");
    });

    it("reads city and state", () => {
        expect(parseCity("Houston, TX")).toEqual({ city: "Houston", state: "TX" });
        expect(parseCity("San Antonio, tx 78201")).toEqual({ city: "San Antonio", state: "TX" });
        expect(parseCity("Houston")).toEqual({ city: "Houston" });
        expect(parseCity("  ")).toEqual({});
    });
});
