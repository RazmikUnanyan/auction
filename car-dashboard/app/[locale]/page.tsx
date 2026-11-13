import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import CarTable from "@/components/CarTable";
import DashboardHeader from "@/components/DashboardHeader";
import { JetBrains_Mono, Manrope } from "next/font/google";
import { getCurrentUser } from "@/lib/auth/current-user";
import { canUseFbFeatures, isAdminEmail } from "@/lib/auth/admin";
import { computeHeat, fbTotals, type Heat } from "@/lib/fb-heat";

export const dynamic = "force-dynamic";

// Шрифты страницы "My Cars" (редизайн таблицы инвентаря): Manrope — текст,
// JetBrains Mono — VIN и Lane/Run. Подключаются как CSS-переменные на <main
// className="inv">, остальные страницы их не используют.
const manrope = Manrope({ subsets: ["latin", "cyrillic"], weight: ["400", "500", "600", "700"], variable: "--font-manrope", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin", "cyrillic"], weight: ["400", "500"], variable: "--font-jbmono", display: "swap" });

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const t = await getTranslations("dashboard");
  // Синхронизация с Facebook (цены, Clicks/Saves/Messages, спрос) пока только
  // для админов и роли FB (FB_FEATURES_EMAILS) — остальным не грузим и не показываем.
  const isAdmin = isAdminEmail(user.email);
  const fbFeatures = canUseFbFeatures(user.email);
  const cars = await prisma.car.findMany({ where: { userId: user.id, status: { not: ARCHIVE_STATUS } }, orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
  const parsed = cars.map(parseCarListItem);
  const inquiryGroups = fbFeatures ? await prisma.fbInquiry.groupBy({ by: ["carId"], where: { userId: user.id }, _count: { _all: true } }) : [];
  // Последняя цена, прочитанная расширением с Facebook, по каждой машине —
  // колонка "Price" показывает её вместо целевой (см. displayPrice в CarTable).
  const latestFbPrices = fbFeatures
    ? await prisma.fbPriceSnapshot.findMany({
        where: { userId: user.id },
        orderBy: { observedAt: "desc" },
        distinct: ["carId"],
        select: { carId: true, price: true },
      })
    : [];
  const fbPrices = Object.fromEntries(latestFbPrices.map((p) => [p.carId, p.price]));
  // Clicks / Saves / Messages со страницы Listings — сумма за всё время по всем
  // снимкам (см. totalOverTime). Число диалогов — Messages за всё время или
  // число тредов из старой синхронизации инбокса, что больше.
  const fbSnaps = fbFeatures
    ? await prisma.fbClickSnapshot.findMany({
        where: { userId: user.id },
        orderBy: { observedAt: "asc" },
        select: { carId: true, clicks: true, saves: true, messages: true, observedAt: true },
      })
    : [];
  const snapsByCar = new Map<string, typeof fbSnaps>();
  for (const s of fbSnaps) snapsByCar.set(s.carId, [...(snapsByCar.get(s.carId) ?? []), s]);
  const statsByCar = new Map([...snapsByCar].map(([carId, snaps]) => [carId, fbTotals(snaps)]));
  const firstSeen = new Map([...snapsByCar].map(([carId, snaps]) => [carId, snaps[0].observedAt]));
  const inquiryCounts: Record<string, number> = Object.fromEntries(inquiryGroups.map((g) => [g.carId, g._count._all]));
  for (const [carId, s] of statsByCar) inquiryCounts[carId] = Math.max(inquiryCounts[carId] ?? 0, s.messages);
  // "Горячее предложение" (см. lib/fb-heat.ts) — для непроданных машин с
  // данными с Facebook (статус в дашборде могут не перевести в listed);
  // дни считаем с публикации, а если она неизвестна — с первого снимка.
  const heat: Record<string, Heat> = {};
  for (const car of parsed) {
    if (car.status === "sold") continue;
    const s = statsByCar.get(car.id);
    const messages = inquiryCounts[car.id] ?? 0;
    if (!s && !messages) continue;
    const since = car.listedAt ?? firstSeen.get(car.id) ?? car.createdAt;
    heat[car.id] = computeHeat({ messages, saves: s?.saves ?? 0, clicks: s?.clicks ?? 0 }, new Date(since));
  }
  const analysisSettings = await prisma.analysisSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

  return (
    <main className={`page inv ${manrope.variable} ${jetbrainsMono.variable}`} style={{ maxWidth: 1500 }}>
      <DashboardHeader title={t("title")} count={parsed.length} email={user.email} showFbSync={fbFeatures} />

      <div>
        <CarTable cars={parsed} inquiryCounts={inquiryCounts} heat={heat} fbPrices={fbPrices} isAdmin={isAdmin} fbFeatures={fbFeatures}
          analysisSettings={{ bidMarkupOverMmr: analysisSettings.bidMarkupOverMmr, targetMarkupOverCost: analysisSettings.targetMarkupOverCost }}
        />
      </div>
    </main>
  );
}
