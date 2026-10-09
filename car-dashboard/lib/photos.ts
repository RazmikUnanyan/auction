// Фото с заменённым фоном лежат в Vercel Blob под cars/<carId>/processed-<суффикс>.<ext>
// (см. app/api/cars/[id]/photos/route.ts). По адресу и узнаём, что фото уже
// обработано: окно публикации не запускает для него замену фона повторно.
const PROCESSED_PATH = /\/cars\/[^/]+\/processed[-.][^/]*$/;

export function isProcessedPhotoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.hostname.endsWith(".blob.vercel-storage.com") && PROCESSED_PATH.test(u.pathname);
  } catch {
    return false;
  }
}
