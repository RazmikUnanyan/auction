import { describe, expect, it } from "vitest";
import { newBrowserProfile, parseProxyUrl, proxyHost, readBrowserProfile } from "../proxy";

describe("proxy URL", () => {
    it("parses http with a login", () => {
        const p = parseProxyUrl("http://us%40er:p%3Ass@gate.example.com:7000");
        expect(p).toEqual({ server: "http://gate.example.com:7000", username: "us@er", password: "p:ss" });
        expect(proxyHost(p)).toBe("gate.example.com:7000");
    });
    it("parses socks5 without a login", () => {
        expect(parseProxyUrl("socks5://10.0.0.1:1080")).toEqual({ server: "socks5://10.0.0.1:1080" });
    });
    it("rejects bad input", () => {
        expect(() => parseProxyUrl("gate.example.com:7000")).toThrow();
        expect(() => parseProxyUrl("ftp://a:b@host:21")).toThrow();
        expect(() => parseProxyUrl("http://host")).toThrow();
        expect(() => parseProxyUrl("http://host:80/path")).toThrow();
        expect(() => parseProxyUrl("socks5://u:p@host:1080")).toThrow();
    });
});

describe("browser profile", () => {
    it("is created with the account timezone and read back", () => {
        const p = newBrowserProfile("America/Chicago", () => 0.99);
        expect(p.timezoneId).toBe("America/Chicago");
        expect(p.viewport).toEqual({ width: 1536, height: 864 });
        expect(readBrowserProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
    });
    it("ignores malformed stored values", () => {
        expect(readBrowserProfile(null)).toBeNull();
        expect(readBrowserProfile({ timezoneId: "UTC", locale: "en-US", viewport: { width: 10, height: 10 } })).toBeNull();
        expect(readBrowserProfile({ locale: "en-US" })).toBeNull();
    });
});
