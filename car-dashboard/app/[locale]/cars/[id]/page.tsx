import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

export const dynamic = "force-dynamic";

// Добавляет ?carId=<id> к ссылке на отчёт AutoCheck — по нему content script
// расширения (content-scripts/autocheck.js) на странице отчёта понимает, для
// какой машины дашборда парсить и сохранять данные (см. POST
// /api/cars/[id]/autocheck). Адрес самого дашборда расширение уже знает из
// своих настроек — сюда его прокидывать не нужно.
function withCarId(url: string, carId: string): string {
    try {
        const u = new URL(url);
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
    const { id } = await params;
    const car = await prisma.car.findUnique({ where: { id } });
    if (!car) notFound();
    const parsed = parseCar(car);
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

            {parsed.images.length > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 8, marginBottom: 20 }}>
                    {parsed.images.map((src, i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={i} src={src} alt="" style={{ width: "100%", height: 100, objectFit: "cover", borderRadius: 8 }} />
                    ))}
                </div>
            )}

            <div className="card" style={{ padding: 20 }}>
                <table style={{ fontSize: 14, borderCollapse: "collapse", width: "100%" }}>
                    <tbody>
                    {[
                        [t("fields.mmr"), parsed.mmr ? `$${parsed.mmr}` : null],
                        [t("fields.price"), parsed.price ? `$${parsed.price}` : null],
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

            {parsed.description && (
                <>
                    <h3 style={{ fontSize: 16, marginTop: 24, marginBottom: 8 }}>{t("descriptionHeading")}</h3>
                    <p style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{parsed.description}</p>
                </>
            )}
        </main>
    );
}
