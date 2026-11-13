import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import { notFound, redirect } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import CarDescriptionSection from "@/components/CarDescriptionSection";
import FbDemandCard from "@/components/FbDemandCard";
import { fbTotals } from "@/lib/fb-heat";
import PhotoGallery from "@/components/PhotoGallery";
import { getCurrentUser } from "@/lib/auth/current-user";
import { canUseFbFeatures } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

// Добавляет ?carId=<id> к ссылке на отчёт AutoCheck — по нему content script
// расширения (content-scripts/autocheck.js) на странице отчёта понимает, для
// какой машины дашборда парсить и сохранять данные (см. POST
// /api/cars/[id]/autocheck). Адрес самого дашборда расширение уже знает из
// своих настроек — сюда его прокидывать не нужно.
function withCarId(url: string, carId: string): string {
    try {
        const u = new URL(url);
        // Ссылка Manheim на отчёт подписана (cs=...) — не меняем её, расширение
        // найдёт машину по VIN.
        if (u.hostname === "vehiclehistservice.manheim.com") return url;
        u.searchParams.set("carId", carId);
        return u.toString();
    } catch {
        return url;
    }
}

export default async function CarDetailPage({
                                                params,
                                            }: {
    params: Promise<{ id: string }>;
}) {
    const user = await getCurrentUser();
    if (!user) redirect("/login");

    const { id } = await params;
    const car = await prisma.car.findFirst({ where: { id, userId: user.id } });
    if (!car) notFound();
    const parsed = parseCar(car);
    // Данные синхронизации с Facebook (спрос, цена с FB) только для админов и роли FB.
    const fbFeatures = canUseFbFeatures(user.email);
    const inquiries = await prisma.fbInquiry.findMany({
        where: { carId: id, userId: user.id },
        orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { firstSeenAt: "desc" }],
        select: { id: true, buyerName: true, lastMessage: true, lastMessageAt: true, firstSeenAt: true },
    });
    const fbSnaps = await prisma.fbClickSnapshot.findMany({
        where: { carId: id, userId: user.id },
        orderBy: { observedAt: "asc" },
        select: { clicks: true, saves: true, messages: true },
    });
    const fbMessages = Math.max(inquiries.length, fbTotals(fbSnaps).messages);
    const latestFb = !fbFeatures ? null : await prisma.fbPriceSnapshot.findFirst({
        where: { carId: id, userId: user.id },
        orderBy: { observedAt: "desc" },
        select: { price: true },
    });
    const shownPrice = latestFb?.price ?? parsed.aiTargetPrice;
    const t = await getTranslations("carDetail");
    const tCommon = await getTranslations("common");

    return (
        <main className="page" style={{ maxWidth: 900 }}>
            <Link href="/" className="link" style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
                <ArrowLeft size={13} /> {tCommon("backToList")}
            </Link>
            <h1 className="page-title" style={{ marginTop: 8 }}>
                {parsed.year} {parsed.make} {parsed.model} {parsed.trim}
            </h1>
            <p className="page-subtitle mono">
                VIN: {parsed.vin} · {parsed.location}
            </p>

            <div style={{ display: "flex", gap: 8, margin: "16px 0", flexWrap: "wrap" }}>
                {parsed.autocheckUrl && (
                    <a
                        href={withCarId(parsed.autocheckUrl, parsed.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-outline"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                        {t("autocheckReport")} <ExternalLink size={13} />
                    </a>
                )}
                {parsed.sourceUrl && (
                    <a
                        href={parsed.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-outline"
                        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                        {t("auctionPage")} <ExternalLink size={13} />
                    </a>
                )}
            </div>

            <PhotoGallery images={parsed.images} />

            <div className="card" style={{ padding: 20 }}>
                <table style={{ fontSize: 14, borderCollapse: "collapse", width: "100%" }}>
                    <tbody>
                    {[
                        [t("fields.mmr"), parsed.mmr ? `$${parsed.mmr}` : null],
                        [t("fields.price"), shownPrice ? `$${Math.round(shownPrice).toLocaleString()}` : parsed.price ? `$${parsed.price}` : null],
                        [t("fields.mileage"), parsed.mileage ? `${Number(parsed.mileage).toLocaleString()} mi` : null],
                        [t("fields.transmission"), parsed.transmission],
                        [t("fields.drivetrain"), parsed.drivetrain],
                        [t("fields.engine"), parsed.engine],
                        [t("fields.body"), parsed.body],
                        [t("fields.exteriorColor"), parsed.exteriorColor],
                        [t("fields.interiorColor"), parsed.interiorColor],
                    ].map(([label, value]) => (
                        <tr key={label} style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={{ padding: "8px 12px 8px 0", color: "var(--text-muted)", width: 160 }}>{label}</td>
                            <td style={{ padding: "8px 0" }}>{value || "—"}</td>
                        </tr>
                    ))}
                    </tbody>
                </table>
            </div>

            {fbFeatures && <FbDemandCard
                carId={parsed.id}
                title={`${parsed.year ?? ""} ${parsed.make ?? ""} ${parsed.model ?? ""}`.trim()}
                messages={fbMessages}
                inquiries={inquiries.map((i) => ({
                    id: i.id,
                    buyerName: i.buyerName,
                    lastMessage: i.lastMessage,
                    at: (i.lastMessageAt ?? i.firstSeenAt).toISOString(),
                }))}
            />}

            {parsed.damage.length > 0 && (
                <>
                    <h3 style={{ fontSize: 16, marginTop: 24, marginBottom: 8 }}>{t("damageHeading")}</h3>
                    <ul style={{ fontSize: 14, paddingLeft: 20 }}>
                        {parsed.damage.map((d, i) => <li key={i}>{d}</li>)}
                    </ul>
                </>
            )}

            {parsed.features.length > 0 && (
                <>
                    <h3 style={{ fontSize: 16, marginTop: 24, marginBottom: 8 }}>{t("featuresHeading")}</h3>
                    <p style={{ fontSize: 14, color: "var(--text-muted)" }}>{parsed.features.join(", ")}</p>
                </>
            )}

            <CarDescriptionSection car={parsed} />
        </main>
    );
}
