// Админ определяется одним email'ом в переменной окружения ADMIN_EMAIL —
// без отдельного поля/роли в БД. Даёт доступ к /admin (аналитика по
// пользователям, см. lib/admin-stats.ts).
export function isAdminEmail(email: string | null | undefined) {
  const admin = process.env.ADMIN_EMAIL;
  if (!admin || !email) return false;
  return admin.trim().toLowerCase() === email.trim().toLowerCase();
}
