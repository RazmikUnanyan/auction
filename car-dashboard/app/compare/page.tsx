import { prisma } from "@/lib/prisma";
import { parseCar, type CarWithParsed } from "@/lib/car";
import Link from "next/link";

export const dynamic = "force-dynamic";

const ROWS: { key: keyof CarWithParsed; label: string }[] = [
  { key: "vin", label: "VIN" },
  { key: "year", label: "Год" },
  { key: "make", label: "Марка" },
  { key: "model", label: "Модель" },
  { key: "trim", label: "Комплектация" },
  { key: "mileage", label: "Пробег" },
  { key: "mmr", label: "MMR" },
  { key: "price", label: "Цена" },
  { key: "transmission", label: "Трансмиссия" },
  { key: "drivetrain", label: "Привод" },
  { key: "engine", label: "Двигатель" },
  { key: "body", label: "Кузов" },
  { key: "exteriorColor", label: "Цвет кузова" },
  { key: "interiorColor", label: "Цвет салона" },
  { key: "location", label: "Локация" },
];

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>;
}) {
  const { ids } = await searchParams;
  const idList = (ids ?? "").split(",").filter(Boolean);
  const cars = await prisma.car.findMany({ where: { id: { in: idList } } });
  const parsed = idList
    .map((id) => cars.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map(parseCar);

  return (
    <main className="page">
      <Link href="/" className="link" style={{ fontSize: 13 }}>← Назад к списку</Link>
      <h1 className="page-title" style={{ marginTop: 8, marginBottom: 20 }}>Сравнение машин</h1>

      {parsed.length < 2 ? (
        <p style={{ color: "var(--text-muted)" }}>Выбери минимум 2 машины на главной странице.</p>
      ) : (
        <div className="card table-wrap" style={{ padding: 16 }}>
          <table className="data-table" style={{ minWidth: 600 }}>
            <thead>
              <tr>
                <th style={{ cursor: "default" }}></th>
                {parsed.map((car) => (
                  <th key={car.id} style={{ cursor: "default", minWidth: 180, textTransform: "none" }}>
                    {car.images[0] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={car.images[0]} alt="" style={{ width: "100%", height: 100, objectFit: "cover", borderRadius: 8, marginBottom: 6 }} />
                    )}
                    <Link href={`/cars/${car.id}`} className="link" style={{ fontSize: 14 }}>
                      {car.year} {car.make} {car.model}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.key}>
                  <td style={{ color: "var(--text-muted)", fontWeight: 600 }}>{row.label}</td>
                  {parsed.map((car) => (
                    <td key={car.id}>
                      {String(car[row.key] ?? "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
