// Список архивных машин для /admin. "Удаление" машины из CarTable на самом
// деле архивирует её (см. buildArchiveUpdate в lib/car.ts) — строка остаётся
// в БД со статусом "archive", урезанная до базовых полей, MMR и одного фото.
// Тут просто читаем эти урезанные строки по всем пользователям сразу —
// ничего дополнительно резать не нужно, archive-строка и так минимальна.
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
      mileage: true, mmr: true, price: true, images: true, updatedAt: true,
      user: { select: { email: true } },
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
      hasPhoto,
      archivedAt: c.updatedAt.toISOString(),
    };
  });
}
