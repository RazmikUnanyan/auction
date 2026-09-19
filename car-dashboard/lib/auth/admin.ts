// Админ(ы) определяются списком email'ов в ALLOWED_EMAILS (через запятую) —
// без отдельного поля/роли в БД. Регистрация на дашборде открыта всем, этот
// список только решает, кому виден пункт "Admin" в сайдбаре и кто может
// открыть /admin (аналитика по пользователям, см. lib/admin-stats.ts).
export function isAdminEmail(email: string | null | undefined) {
  const raw = process.env.ALLOWED_EMAILS;
  if (!raw || !email) return false;

  const allowlist = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return allowlist.includes(email.trim().toLowerCase());
}
