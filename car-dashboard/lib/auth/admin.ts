function emailInList(listEnv: string | undefined, email: string | null | undefined) {
  if (!listEnv || !email) return false;
  const allowlist = listEnv
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email.trim().toLowerCase());
}

// Админ(ы) определяются списком email'ов в ALLOWED_EMAILS (через запятую) —
// без отдельного поля/роли в БД. Регистрация на дашборде открыта всем, этот
// список только решает, кому виден пункт "Admin" в сайдбаре и кто может
// открыть /admin (аналитика по пользователям, см. lib/admin-stats.ts).
export function isAdminEmail(email: string | null | undefined) {
  return emailInList(process.env.ALLOWED_EMAILS, email);
}

// Роль "FB": доступ к функциям синхронизации с Facebook (кнопка Sync, колонка
// Demand, цены с FB, статус Testing) без доступа к админ-панели. Список email'ов
// в FB_FEATURES_EMAILS (через запятую); админам эти функции доступны всегда.
export function canUseFbFeatures(email: string | null | undefined) {
  return isAdminEmail(email) || emailInList(process.env.FB_FEATURES_EMAILS, email);
}
