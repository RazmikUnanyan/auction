import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { CarWithParsed } from "@/lib/car";
import CarThumb from "@/components/ui/CarThumb";

const ROW_KEYS: (keyof CarWithParsed)[] = [
    "vin", "year", "make", "model", "trim", "mileage", "mmr", "price",
    "transmission", "drivetrain", "engine", "body", "exteriorColor",
    "interiorColor", "location",
];

export default async function SimpleCompareTable({ cars }: { cars: CarWithParsed[] }) {
    const t = await getTranslations("compare.rows");

    return (
        <div className="card table-wrap" style={{ padding: 16 }}>
            <table className="data-table" style={{ minWidth: 600 }}>
                <thead>
                <tr>
                    <th style={{ cursor: "default" }}></th>
                    {cars.map((car) => (
                        <th key={car.id} style={{ cursor: "default", minWidth: 180, textTransform: "none" }}>
                            <CarThumb
                                carId={car.id}
                                className=""
                                style={{ width: "100%", height: 100, objectFit: "cover", borderRadius: 8, marginBottom: 6 }}
                            />
                            <Link href={`/cars/${car.id}`} className="link" style={{ fontSize: 14 }}>
                                {car.year} {car.make} {car.model}
                            </Link>
                        </th>
                    ))}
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
                </tbody>
            </table>
        </div>
    );
}
