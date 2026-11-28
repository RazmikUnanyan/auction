import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM for the Playwright storageState (Facebook cookies). Stored as
// "v1.<iv>.<tag>.<ciphertext>" (base64url). The key is FB_SESSION_KEY:
// 32 bytes as 64 hex characters (openssl rand -hex 32).

export class SessionKeyError extends Error {}

export function parseKey(hex: string): Buffer {
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
        throw new SessionKeyError("FB_SESSION_KEY must be 64 hex characters (generate one with: openssl rand -hex 32).");
    }
    return Buffer.from(hex, "hex");
}

export function encryptJson(value: unknown, key: Buffer): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptJson<T>(token: string, key: Buffer): T {
    const [version, iv, tag, data] = token.split(".");
    if (version !== "v1" || !iv || !tag || !data) throw new Error("Unknown session format");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plain = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
    return JSON.parse(plain.toString("utf8")) as T;
}
