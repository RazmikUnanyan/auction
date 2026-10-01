import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { ChevronRight, Puzzle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, CAR_LIST_SELECT, parseCarListItem } from "@/lib/car";
import CarBoard from "@/components/CarBoard";
import ExtensionRequiredBanner from "@/components/ExtensionRequiredBanner";
import GuideImage from "@/components/GuideImage";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isAdminEmail } from "@/lib/auth/admin";

// Прямые ссылки на страницы Facebook, которые читает синхронизация —
// открыть их можно и руками, тогда клик "Sync with Facebook" в попапе
// расширения срабатывает сразу (иначе первый клик просто откроет эти же
// вкладки, а синхронизация пройдёт только со второго, см. popup.js).
const FB_INBOX_URL = "https://www.facebook.com/marketplace/inbox";
const FB_LISTINGS_URL = "https://www.facebook.com/marketplace/you/selling";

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
  const inquiryCounts = Object.fromEntries(inquiryGroups.map((g) => [g.carId, g._count._all]));
  // Наценки для формулы ставок — общие для всех (одна строка id=1), правятся
  // в модалке анализа (components/AnalyzeModal.tsx).
  const analysisSettings = await prisma.analysisSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

  return (
    <main className="page">
      <ExtensionRequiredBanner />
      <div className="page-header">
        <div>
          <div className="page-title">{t("title")}</div>
          <div className="page-subtitle">{t("subtitleCount", { count: parsed.length })}</div>
        </div>
      </div>

      {/* "Sync with Facebook" на дашборде временно скрыта: она зависит от
          того, что service worker расширения проживёт до 2 минут без
          перезапуска (см. FbSyncButton.tsx), а Chrome MV3 может убить его
          раньше — тогда кнопка молча зависает. Пока не все обновились на
          extension v0.16.5+, вместо кнопки — сворачиваемая инструкция со
          ссылками на сам попап расширения. Вернуть кнопку: <FbSyncButton />
          вместо этого блока. */}
      <details className="card details-plain" style={{ padding: "14px 16px", marginBottom: 16 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 13.5, display: "flex", alignItems: "center", gap: 8 }}>
          <Puzzle size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
          {t("syncInstructionsTitle")}
          <ChevronRight size={16} className="details-chevron" style={{ color: "var(--text-muted)", marginLeft: "auto", flexShrink: 0 }} />
        </summary>
        <div style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5, marginTop: 10 }}>
          {t.rich("syncInstructionsText", {
            inbox: (chunks) => (
              <a href={FB_INBOX_URL} target="_blank" rel="noreferrer" className="link" style={{ textDecoration: "underline" }}>
                {chunks}
              </a>
            ),
            listings: (chunks) => (
              <a href={FB_LISTINGS_URL} target="_blank" rel="noreferrer" className="link" style={{ textDecoration: "underline" }}>
                {chunks}
              </a>
            ),
          })}
        </div>
        {/* Скриншот попапа расширения — положи файл в car-dashboard/public/,
            и он появится сам; пока файла нет, показывается пунктирная
            заглушка с именем файла (см. GuideImage.tsx). */}
        <GuideImage
          src="/extension-popup-sync.png"
          alt={t("syncInstructionsImageAlt")}
          hint={t("syncInstructionsImageHint")}
        />
      </details>

      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 8 }}>
        {t("hint")}
      </div>
      <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16 }}>
        {t("supportedAuctions")}
      </div>

      <CarBoard
        cars={parsed}
        inquiryCounts={inquiryCounts}
        fbPrices={fbPrices}
        isAdmin={isAdminEmail(user.email)}
        initialBidMarkupOverMmr={analysisSettings.bidMarkupOverMmr}
        initialTargetMarkupOverCost={analysisSettings.targetMarkupOverCost}
      />
    </main>
  );
}
