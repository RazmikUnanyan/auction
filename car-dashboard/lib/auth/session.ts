// Подписанная сессионная кука на Web Crypto (а не Node "crypto") — так эти
// функции работают и в API-роутах, и в middleware (proxy.ts), который
// выполняется в Edge Runtime без доступа к полному Node-модулю crypto.

export const SESSION_COOKIE = "session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней

function toBase64Url(bytes: ArrayBuffer) {
  const arr = new Uint8Array(bytes);
  let str = "";
  for (const b of arr) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET не настроен на сервере (добавь в .env и в переменные окружения Vercel).");
  }
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function sign(payload: string) {
  const key = await getKey();
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return toBase64Url(signature);
}

export async function createSessionValue(userId: string) {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = `${userId}.${expiresAt}`;
  const signature = await sign(payload);
  return { value: `${payload}.${signature}`, expiresAt: new Date(expiresAt) };
}

export async function verifySessionValue(value: string | undefined | null): Promise<{ userId: string } | null> {
  if (!value) return null;
  const [userId, expiresAtStr, signature] = value.split(".");
  if (!userId || !expiresAtStr || !signature) return null;

  const expected = await sign(`${userId}.${expiresAtStr}`);
  if (signature !== expected) return null;

  const expiresAt = Number(expiresAtStr);
  if (!expiresAt || Date.now() > expiresAt) return null;

  return { userId };
}
