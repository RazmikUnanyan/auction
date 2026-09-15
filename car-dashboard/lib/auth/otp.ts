import { createHash, randomInt } from "crypto";

export const OTP_TTL_MS = 10 * 60 * 1000; // код действует 10 минут
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

export function generateOtp() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// Храним не сам код, а его хэш — привязан к email, чтобы один и тот же код
// нельзя было переиспользовать для другого адреса.
export function hashOtp(code: string, email: string) {
  return createHash("sha256").update(`${email}:${code}`).digest("hex");
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
