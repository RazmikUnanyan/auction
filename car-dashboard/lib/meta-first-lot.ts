import { prisma } from "@/lib/prisma";
import { sendCapiEvent } from "@/lib/meta-capi";

// Аукцион по ссылке на лот — то, с какого сайта расширение прислало машину.
function auctionSource(sourceUrl: string | null | undefined): string | null {
  if (!sourceUrl) return null;
  try {
    const host = new URL(sourceUrl).hostname;
    if (host.includes("carmax")) return "carmax";
    if (host.includes("adesa")) return "adesa";
    if (host.includes("manheim")) return "manheim";
  } catch {
    // невалидный URL — источник неизвестен
  }
  return null;
}

// FirstLotAdded (только сервер) — ровно один раз на пользователя. Флаг
// ставится атомарно: при двух одновременных первых лотах updateMany обновит
// строку только в одном запросе, событие уйдёт только из него.
// Вызывается из after() в POST /api/cars — ошибки не долетают до ответа.
// siteUrl — адрес дашборда (event_source_url), lotUrl — ссылка на лот на аукционе.
export async function sendFirstLotEventOnce(userId: string, siteUrl: string, lotUrl: string | null | undefined) {
  try {
    const { count } = await prisma.user.updateMany({
      where: { id: userId, firstLotEventSentAt: null },
      data: { firstLotEventSentAt: new Date() },
    });
    if (count !== 1) return;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, fbp: true, fbc: true, signupIp: true, signupUa: true },
    });
    if (!user) return;

    const source = auctionSource(lotUrl);
    await sendCapiEvent({
      eventName: "FirstLotAdded",
      eventId: `firstlot-${user.id}`,
      sourceUrl: siteUrl,
      email: user.email,
      externalId: user.id,
      fbp: user.fbp,
      fbc: user.fbc,
      ip: user.signupIp,
      userAgent: user.signupUa,
      customData: source ? { source } : undefined,
    });
  } catch (e) {
    console.error("[meta-capi] FirstLotAdded failed:", e instanceof Error ? e.message : e);
  }
}
