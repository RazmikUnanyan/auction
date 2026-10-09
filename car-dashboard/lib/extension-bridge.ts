// Клиентская часть связи дашборд <-> расширение (window.postMessage через
// content-scripts/dashboard-bridge.js). Используется в ExtensionPairing
// (автоподключение при открытии дашборда) и ExtensionStatusBar (статус на главной).

type Reply = { type: string; id?: string; [key: string]: unknown };

const origin = () => window.location.origin;

// Отправляет запрос мосту и ждёт ответ с тем же id (или null по таймауту —
// например, расширения нет).
function request(type: string, replyType: string, payload: Record<string, unknown> = {}, timeoutMs = 5000): Promise<Reply | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || !e.data || e.data.type !== replyType || e.data.id !== id) return;
      cleanup();
      resolve(e.data as Reply);
    };
    const timer = setTimeout(() => { cleanup(); resolve(null); }, timeoutMs);
    function cleanup() {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
    }
    window.addEventListener("message", onMessage);
    window.postMessage({ type, id, ...payload }, origin());
  });
}

// Есть ли расширение. Мост сообщает о себе сам при загрузке (может прийти уже
// после старта React), поэтому слушаем READY, а не только ждём ответ на PING.
export function pingExtension(timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.type === "CAR_DASHBOARD_EXTENSION_READY") { cleanup(); resolve(true); }
    };
    const timer = setTimeout(() => { cleanup(); resolve(false); }, timeoutMs);
    function cleanup() {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
    }
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "CAR_DASHBOARD_PING" }, origin());
  });
}

// Привязано ли расширение к этому дашборду и к текущему аккаунту.
// unknown — не удалось проверить (например, нет сети): в таком случае ключ не трогаем.
export async function checkPairing(email: string): Promise<"paired" | "unpaired" | "unknown"> {
  const r = await request("CAR_DASHBOARD_PAIR_CHECK", "CAR_DASHBOARD_PAIR_STATUS", { origin: origin(), email });
  if (!r || r.error) return "unknown";
  return r.paired ? "paired" : "unpaired";
}

// Выпускает новый API-ключ (старый перестаёт действовать) и передаёт его
// расширению. Ключ не показывается пользователю и нигде не вводится руками.
export async function pairExtension(): Promise<boolean> {
  try {
    const resp = await fetch("/api/settings/api-key", { method: "POST" });
    if (!resp.ok) return false;
    const { apiKey } = (await resp.json()) as { apiKey: string };
    const r = await request("CAR_DASHBOARD_PAIR", "CAR_DASHBOARD_PAIR_DONE", { apiKey, dashboardUrl: origin() });
    return !!r?.ok;
  } catch {
    return false;
  }
}

// Полный сценарий "включил расширение — всё подключилось само".
export type PairResult = "no-extension" | "already" | "connected" | "failed" | "unknown";

export async function ensurePaired(email: string): Promise<PairResult> {
  if (!(await pingExtension())) return "no-extension";
  const state = await checkPairing(email);
  if (state === "paired") return "already";
  if (state === "unknown") return "unknown";
  return (await pairExtension()) ? "connected" : "failed";
}
