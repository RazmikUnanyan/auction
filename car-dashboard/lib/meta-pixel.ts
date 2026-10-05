// Клиентская обёртка над fbq (Meta Pixel). Стандартная заглушка fbq ставится
// синхронно при первом вызове — события копятся в очереди, пока
// fbevents.js (грузится через next/script в components/MetaPixel.tsx) не
// подхватит её. Поэтому порядок "эффект трекера / загрузка скрипта" не важен.

type FbqArgs = unknown[];

type Fbq = ((...args: FbqArgs) => void) & {
  callMethod?: (...args: FbqArgs) => void;
  queue: FbqArgs[];
  push: Fbq;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

let initialized = false;

function getFbq(): Fbq | null {
  if (typeof window === "undefined" || !META_PIXEL_ID) return null;

  if (!window.fbq) {
    const fbq = function (...args: FbqArgs) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    } as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;
  }

  if (!initialized) {
    initialized = true;
    window.fbq("init", META_PIXEL_ID);
  }
  return window.fbq;
}

export function trackPixel(event: string, params: Record<string, unknown> = {}, eventId?: string) {
  const fbq = getFbq();
  if (!fbq) return;
  if (eventId) fbq("track", event, params, { eventID: eventId });
  else fbq("track", event, params);
}
