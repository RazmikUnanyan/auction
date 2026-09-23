// Список архивных машин для /admin. "Удаление" машины из CarTable на самом
// деле архивирует её (см. buildArchiveUpdate в lib/car.ts) — строка остаётся
// в БД со статусом "archive", урезанная до базовых полей, цен, спроса и
// комментария ИИ. Спрос (fbInquiries) — отдельная таблица, которую
// архивация не трогает вообще, поэтому просто считаем связанные записи.
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS } from "@/lib/car";

export interface ArchivedCar {
  id: string;
  userEmail: string;
  year: string | null;
  make: string | null;
  model: string | null;
  trim: string | null;
  vin: string | null;
  mileage: string | null;
  mmr: string | null;
  price: string | null;
  soldPrice: number | null;
  demandCount: number;
  aiComment: string | null;
  hasPhoto: boolean;
  archivedAt: string;
}

// Не грузим на страницу вообще всё, что когда-либо архивировано, — только
// последние по времени архивации.
const ARCHIVED_CARS_LIMIT = 300;

export async function getArchivedCars(): Promise<ArchivedCar[]> {
  const cars = await prisma.car.findMany({
    where: { status: ARCHIVE_STATUS },
    orderBy: { updatedAt: "desc" },
    take: ARCHIVED_CARS_LIMIT,
    select: {
      id: true, vin: true, year: true, make: true, model: true, trim: true,
      mileage: true, mmr: true, price: true, soldPrice: true, aiComment: true,
      images: true, updatedAt: true,
      user: { select: { email: true } },
      _count: { select: { fbInquiries: true } },
    },
  });

  return cars.map((c) => {
    let hasPhoto = false;
    try {
      const parsed = JSON.parse(c.images);
      hasPhoto = Array.isArray(parsed) && parsed.length > 0;
    } catch {
      hasPhoto = false;
    }
    return {
      id: c.id,
      userEmail: c.user.email,
      year: c.year,
      make: c.make,
      model: c.model,
      trim: c.trim,
      vin: c.vin,
      mileage: c.mileage,
      mmr: c.mmr,
      price: c.price,
      soldPrice: c.soldPrice,
      demandCount: c._count.fbInquiries,
      aiComment: c.aiComment,
      hasPhoto,
      archivedAt: c.updatedAt.toISOString(),
    };
  });
}
