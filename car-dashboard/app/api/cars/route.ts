import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_STATUS, parseCar, serializeCarInput, normalizeCarInput } from "@/lib/car";
import { getRequestUserId } from "@/lib/auth/request-user";
import { sendFirstLotEventOnce } from "@/lib/meta-first-lot";

// CORS + Authorization в заголовках — этот эндпоинт (с ?vin=) вызывается
// расширением напрямую со страницы отчёта AutoCheck (другой origin), чтобы
// найти carId по VIN, когда ?carId= не долетел с исходной ссылки (см.
// resolveCarId() в content-scripts/autocheck.js). Authorization нужен и
// расширению (API-ключ, см. lib/auth/api-key.ts), поэтому в списке
// разрешённых заголовков он тоже должен быть — иначе браузер срежет его на
// preflight-запросе.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

// ?vin=... — используется расширением, чтобы найти carId по VIN, когда
// ?carId= в ссылке на отчёт не сохранился (см. content-scripts/autocheck.js).
// Без ?vin= — полный список машин для самого дашборда, как раньше.
export async function GET(req: NextRequest) {
  const userId = await getRequestUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  const vin = req.nextUrl.searchParams.get("vin");
  if (vin) {
    const car = await prisma.car.findUnique({ where: { userId_vin: { userId, vin } }, select: { id: true } });
    return NextResponse.json(car, { headers: CORS_HEADERS });
  }

  const cars = await prisma.car.findMany({ where: { userId, status: { not: ARCHIVE_STATUS } }, orderBy: { createdAt: "desc" } });
  return NextResponse.json(cars.map(parseCar));
}

export async function POST(req: NextRequest) {
  const userId = await getRequestUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }

  const raw = await req.json();
  const body = normalizeCarInput(raw);

  // Если у ЭТОГО пользователя уже есть машина с таким VIN — обновляем её
  // вместо создания дубля. Это удобно, когда расширение повторно отправляет
  // ту же машину со свежими фото/описанием. VIN уникален только в пределах
  // одного аккаунта (см. @@unique([userId, vin]) в schema.prisma) — два
  // разных пользователя могут сохранить одну и ту же машину независимо.
  if (body.vin) {
    const existing = await prisma.car.findUnique({ where: { userId_vin: { userId, vin: body.vin } } });
    if (existing) {
      // Заметки могли поправить руками на дашборде — не затираем их тем, что
      // расширение снова прочитало с аукциона: пустые не трогают поле, уже
      // известный текст пропускаем, новый дописываем в конец.
      const incomingNotes = body.notes?.trim();
      const currentNotes = existing.notes?.trim() ?? "";
      if (!incomingNotes || currentNotes.includes(incomingNotes)) delete body.notes;
      else if (currentNotes) body.notes = `${currentNotes}\n${incomingNotes}`;
      const updated = await prisma.car.update({
        where: { id: existing.id },
        data: serializeCarInput(body),
      });
      return NextResponse.json(parseCar(updated));
    }
  }

  const created = await prisma.car.create({ data: { ...serializeCarInput(body), userId } });
  // Первый лот в аккаунте — событие FirstLotAdded в Meta (один раз, после ответа).
  after(() => sendFirstLotEventOnce(userId, `${req.nextUrl.origin}/`, created.sourceUrl));
  return NextResponse.json(parseCar(created), { status: 201 });
}
