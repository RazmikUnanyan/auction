// Если ALLOWED_EMAILS задан в .env — входить могут только эти адреса
// (первый успешный вход создаёт для них User). Если переменная не задана —
// вход открыт для любого email (удобно для локальной разработки).
export function isAllowedEmail(email: string) {
  const raw = process.env.ALLOWED_EMAILS;
  if (!raw) return true;

  const allowlist = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return allowlist.length === 0 || allowlist.includes(email);
}
