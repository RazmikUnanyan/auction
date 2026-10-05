import { createHash } from "crypto";

// Серверная отправка событий в Meta Conversions API. Пара к браузерному
// пикселю (components/MetaPixel.tsx): одинаковые event_name + event_id из
// браузера и сервера Meta склеивает в одно событие (дедупликация).
// Без META_CAPI_TOKEN (локальная разработка) — тихо ничего не делает.

const DEFAULT_GRAPH_VERSION = "v26.0";
const REQUEST_TIMEOUT_MS = 5000;

export type CapiEvent = {
  eventName: string;
  eventId: string;
  sourceUrl?: string | null;
  email?: string | null;
  externalId?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  customData?: Record<string, string | number | boolean>;
};

function sha256(value: string) {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export async function sendCapiEvent(event: CapiEvent): Promise<void> {
  const token = process.env.META_CAPI_TOKEN;
  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  if (!token || !pixelId) return;

  const version = process.env.META_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const testEventCode = process.env.META_TEST_EVENT_CODE;

  // em/external_id хэшируем (требование Meta), fbp/fbc/IP/UA — как есть.
  const userData: Record<string, string[] | string> = {};
  if (event.email) userData.em = [sha256(event.email)];
  if (event.externalId) userData.external_id = [sha256(event.externalId)];
  if (event.fbp) userData.fbp = event.fbp;
  if (event.fbc) userData.fbc = event.fbc;
  if (event.ip) userData.client_ip_address = event.ip;
  if (event.userAgent) userData.client_user_agent = event.userAgent;

  const payload = {
    data: [
      {
        event_name: event.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: event.eventId,
        action_source: "website",
        ...(event.sourceUrl ? { event_source_url: event.sourceUrl } : {}),
        user_data: userData,
        ...(event.customData ? { custom_data: event.customData } : {}),
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };

  // Токен — в теле, а не в URL: так он не попадёт в логи с URL запроса.
  const url = `https://graph.facebook.com/${version}/${pixelId}/events`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, access_token: token }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`[meta-capi] ${event.eventName} failed: HTTP ${res.status} ${text.slice(0, 500)}`);
    }
  } catch (e) {
    console.error(`[meta-capi] ${event.eventName} failed:`, e instanceof Error ? e.message : e);
  }
}

// IP клиента за прокси Vercel — первый адрес в x-forwarded-for.
export function getClientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || headers.get("x-real-ip") || null;
}
