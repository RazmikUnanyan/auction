import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { CarWithParsed } from "@/lib/car";
import { getFlaggedProblems, getMileageDiscrepancy, hasCleanTitle, isAutoCheckRisky } from "@/lib/autocheck";
import CarThumb from "@/components/ui/CarThumb";

const ROW_KEYS: (keyof CarWithParsed)[] = [
    "vin", "year", "make", "model", "trim", "mileage", "mmr", "price",
    "transmission", "drivetrain", "engine", "body", "exteriorColor",
    "interiorColor", "location",
];

export default async function SimpleCompareTable({ cars }: { cars: CarWithParsed[] }) {
    const t = await getTranslations("compare.rows");
    const tAutoCheck = await getTranslations("autocheck");

    return (
        <div className="card table-wrap" style={{ padding: 16 }}>
            <table className="data-table" style={{ minWidth: 600 }}>
                <thead>
                <tr>
                    <th style={{ cursor: "default" }}></th>
                    {cars.map((car) => {
                        const risky = isAutoCheckRisky(car);
                        return (
                            <th
                                key={car.id}
                                style={{
                                    cursor: "default",
                                    minWidth: 180,
                                    textTransform: "none",
                                    ...(risky
                                        ? { background: "var(--danger-bg)", borderRadius: 8, boxShadow: "0 0 0 2px var(--danger-text) inset" }
                                        : {}),
                                }}
                            >
                                <CarThumb
                                    carId={car.id}
                                    className=""
                                    style={{ width: "100%", height: 100, objectFit: "cover", borderRadius: 8, marginBottom: 6 }}
                                />
                                <Link href={`/cars/${car.id}`} className="link" style={{ fontSize: 14 }}>
                                    {car.year} {car.make} {car.model}
                                </Link>
                                {risky && (
                                    <div style={{ marginTop: 4 }}>
                                        <span className="badge badge-danger">{tAutoCheck("badgeRisk")}</span>
                                    </div>
                                )}
                            </th>
                        );
                    })}
                </tr>
                </thead>
                <tbody>
                {ROW_KEYS.map((key) => (
                    <tr key={key}>
                        <td style={{ color: "var(--text-muted)", fontWeight: 600 }}>{t(key)}</td>
                        {cars.map((car) => (
                            <td key={car.id}>{String(car[key] ?? "—")}</td>
                        ))}
                    </tr>
                ))}
                <tr>
                    <td style={{ color: "var(--text-muted)", fontWeight: 600 }}>{tAutoCheck("modalTitle")}</td>
                    {cars.map((car) => {
                        const flagged = getFlaggedProblems(car);
                        const mileageDiff = getMileageDiscrepancy(car);
                        if (!car.hasAutoCheck) {
                            return (
                                <td key={car.id} style={{ color: "var(--text-muted)" }}>
                                    {tAutoCheck("badgeNo")}
                                </td>
                            );
                        }
                        return (
                            <td key={car.id}>
                                {!isAutoCheckRisky(car) ? (
                                    <span className="badge badge-success">
                                        {hasCleanTitle(car) ? tAutoCheck("badgeCleanTitle") : tAutoCheck("badgeYes")}
                                    </span>
                                ) : (
                                    <div style={{ fontSize: 12.5, color: "var(--danger-text)" }}>
                                        {flagged.map((name) => (
                                            <div key={name}>⚠ {name}</div>
                                        ))}
                                        {mileageDiff !== null && (
                                            <div>{tAutoCheck("mileageDiscrepancy", { diff: mileageDiff.toLocaleString() })}</div>
                                        )}
                                    </div>
                                )}
                            </td>
                        );
                    })}
                </tr>
                </tbody>
            </table>
        </div>
    );
}
