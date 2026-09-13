import { prisma } from "@/lib/prisma";
import { parseCar } from "@/lib/car";
import CarTable from "@/components/CarTable";
import Link from "next/link";

export const dynamic = "force-dynamic";

function toNumber(value: string | null | undefined) {
  if (!value) return null;
  const n = Number(String(value).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export default async function DashboardPage() {
  const cars = await prisma.car.findMany({ orderBy: { createdAt: "desc" } });
  const parsed = cars.map(parseCar);

  const mmrValues = parsed.map((c) => toNumber(c.mmr)).filter((n): n is number => n !== null);
  const avgMmr = mmrValues.length ? Math.round(mmrValues.reduce((a, b) => a + b, 0) / mmrValues.length) : null;
  const listedCount = parsed.filter((c) => c.status === "listed").length;
  const soldCount = parsed.filter((c) => c.status === "sold").length;

  return (
    <main className="page">
      <div className="page-header">
        <div>
          <div className="page-title">Мои машины</div>
          <div className="page-subtitle">
            {parsed.length} {parsed.length === 1 ? "машина" : "машин"} в базе
          </div>
        </div>
        <Link href="/cars/new" className="btn btn-primary">+ Добавить машину</Link>
      </div>

      <div className="stat-grid">
        <div className="card stat-card">
          <div className="stat-label">Всего машин</div>
          <div className="stat-value">{parsed.length}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Средний MMR</div>
          <div className="stat-value">{avgMmr !== null ? `$${avgMmr.toLocaleString()}` : "—"}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Опубликовано</div>
          <div className="stat-value">{listedCount}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Продано</div>
          <div className="stat-value">{soldCount}</div>
        </div>
      </div>

      <div className="card" style={{ padding: 16 }}>
        <CarTable cars={parsed} />
      </div>
    </main>
  );
}
