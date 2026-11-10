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

// Аккаунт с постоянным кодом входа (для команды / ревью в сторах): письмо не
// отправляется, а код всегда один и тот же — STATIC_LOGIN_CODE. Лимиты попыток,
// срок жизни и кулдаун работают как для обычного кода.
export function getStaticLoginCode(email: string): string | null {
  const staticEmail = process.env.STATIC_LOGIN_EMAIL;
  const code = process.env.STATIC_LOGIN_CODE?.trim();
  if (!staticEmail || !code || !/^\d{6}$/.test(code)) return null;
  return normalizeEmail(staticEmail) === email ? code : null;
}
