import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import CarTable from "@/components/CarTable";
import ExtensionStatusBar from "@/components/ExtensionStatusBar";
import FbSyncButton from "@/components/FbSyncButton";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const t = await getTranslations("dashboard");
  const cars = await prisma.car.findMany({ where: { userId: user.id, status: { not: ARCHIVE_STATUS } }, orderBy: { createdAt: "desc" }, select: CAR_LIST_SELECT });
  const parsed = cars.map(parseCarListItem);
  const inquiryGroups = await prisma.fbInquiry.groupBy({ by: ["carId"], where: { userId: user.id }, _count: { _all: true } });
  // Последняя цена, прочитанная расширением с Facebook, по каждой машине —
  // колонка "Price" показывает её вместо целевой (см. displayPrice в CarTable).
  const latestFbPrices = await prisma.fbPriceSnapshot.findMany({
    where: { userId: user.id },
    orderBy: { observedAt: "desc" },
    distinct: ["carId"],
    select: { carId: true, price: true },
  });
  const fbPrices = Object.fromEntries(latestFbPrices.map((p) => [p.carId, p.price]));
  // Число диалогов: счётчик Messages со страницы Listings (последний снимок)
  // или число тредов из старой синхронизации инбокса — что больше.
  const latestFbStats = await prisma.fbClickSnapshot.findMany({
    where: { userId: user.id, messages: { not: null } },
    orderBy: { observedAt: "desc" },
    distinct: ["carId"],
    select: { carId: true, messages: true },
  });
  const inquiryCounts: Record<string, number> = Object.fromEntries(inquiryGroups.map((g) => [g.carId, g._count._all]));
  for (const s of latestFbStats) inquiryCounts[s.carId] = Math.max(inquiryCounts[s.carId] ?? 0, s.messages ?? 0);
  const analysisSettings = await prisma.analysisSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

  return (
    <main className="page" style={{ maxWidth: 1500 }}>
      <div className="page-header dash-header">
        <div>
          <div className="page-title">{t("title")}</div>
          <div className="page-subtitle">{t("subtitleCount", { count: parsed.length })}</div>
        </div>
        {/* Справа от заголовка: статус расширения и под ним инструкция по
            синхронизации с Facebook (page-header раскладывает по краям). */}
        <div className="dash-header-side">
          <ExtensionStatusBar email={user.email} />
          {/* Кнопка просит расширение открыть в фоне страницу Listings на
              Facebook и прочитать оттуда цену, Clicks, Saves и Messages по
              каждому объявлению (см. FbSyncButton.tsx и
              auction-to-marketplace/content-scripts/fb-selling.js). */}
          <FbSyncButton />
        </div>
      </div>

      <div>
        <CarTable cars={parsed} inquiryCounts={inquiryCounts} fbPrices={fbPrices} isAdmin={isAdminEmail(user.email)}
          analysisSettings={{ bidMarkupOverMmr: analysisSettings.bidMarkupOverMmr, targetMarkupOverCost: analysisSettings.targetMarkupOverCost }}
        />
      </div>
    </main>
  );
}
