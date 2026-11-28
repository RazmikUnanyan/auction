import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptJson, encryptJson, parseKey } from "../crypto";

describe("session encryption (AES-256-GCM)", () => {
    const key = parseKey(randomBytes(32).toString("hex"));

    it("round-trips the storage state", () => {
        const state = { cookies: [{ name: "c_user", value: "1" }], origins: [] };
        const token = encryptJson(state, key);
        expect(token.startsWith("v1.")).toBe(true);
        expect(token).not.toContain("c_user");
        expect(decryptJson(token, key)).toEqual(state);
    });

    it("fails with another key or tampered data", () => {
        const token = encryptJson({ a: 1 }, key);
        expect(() => decryptJson(token, parseKey(randomBytes(32).toString("hex")))).toThrow();
        const parts = token.split(".");
        parts[3] = Buffer.from("tampered").toString("base64url");
        expect(() => decryptJson(parts.join("."), key)).toThrow();
    });

    it("validates the key format", () => {
        expect(() => parseKey("abc")).toThrow(/64 hex/);
    });
});
