import { Prisma, type Car as PrismaCar } from "@prisma/client";

// Разобранная версия Car для использования в UI — JSON-строки полей
// images/features/damage превращены обратно в массивы. Сами байты
// reportFileData сюда не попадают (могут быть увесистыми) — вместо них
// только hasReport (настоящая колонка в БД, см. schema.prisma); сам файл
// отдаётся отдельно через /api/cars/[id]/report.
export type CarWithParsed = Omit<PrismaCar, "images" | "features" | "damage" | "reportFileData"> & {
  images: string[];
  features: string[];
  damage: string[];
};

// Для страницы одной машины (/cars/[id]) и других мест, которым реально
// нужны все поля разом — тянет CAR-модель целиком (кроме самого блоба
// reportFileData). НЕ использовать в списках/на страницах с прыжками между
// машинами — там нужен parseCarListItem ниже.
export function parseCar(car: PrismaCar): CarWithParsed {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- reportFileData сознательно выкидываем из rest, дальше не используем
  const { reportFileData, ...rest } = car;
  return {
    ...rest,
    images: safeParseArray(car.images),
    features: safeParseArray(car.features),
    damage: safeParseArray(car.damage),
  };
}

// Набор полей для СПИСКОВЫХ страниц (/, /analysis, /expenses, /compare) —
// сознательно БЕЗ images/damage/features/description/reportFileData и т.п.:
// это как раз то, что раздувало RSC-payload при каждом переходе между
// страницами (base64-фото и base64-отчёты, целиком тянущиеся из Prisma без
// select и целиком же сериализующиеся в пропсы клиентских компонентов).
// Превью машины в списках показывается через отдельный HTTP-эндпоинт
// /api/cars/[id]/thumbnail, а не встраивается в дерево компонентов.
export const CAR_LIST_SELECT = {
  id: true, vin: true, title: true, year: true, make: true, model: true, trim: true,
  mileage: true, transmission: true, drivetrain: true, engine: true, body: true,
  exteriorColor: true, interiorColor: true, location: true, price: true, mmr: true,
  status: true, hasReport: true, notes: true, sourceUrl: true,
  expensesNotes: true, expensesTotal: true, soldPrice: true, soldAt: true, listedAt: true,
  fbListingId: true,
  aiTitleStatus: true, aiOpenComplaints: true, aiOwnersCount: true, aiMinBid: true,
  aiMaxBid: true, aiPurchaseFee: true, aiTargetPrice: true, aiSaleFee: true,
  aiNetProceeds: true, aiExpectedProfit: true, aiRiskLevel: true, aiComment: true,
  aiAnalyzedAt: true,
  // Структурированные данные AutoCheck — все скалярные, ничего тяжёлого вроде
  // images/reportFileData, поэтому спокойно тянем целиком в списки (нужны и
  // для бейджа в таблице, и для риск-флагов на /compare, см. lib/autocheck.ts).
  hasAutoCheck: true, autoCheckVin: true, autoCheckClass: true, autoCheckAge: true,
  autoCheckLastState: true, autoCheckTitleNumber: true, autoCheckOwnerStartDate: true,
  autoCheckLastEventDate: true, autoCheckOdometer: true, autoCheckOdometerDate: true,
  autoCheckRecordCount: true, autoCheckProblems: true, autoCheckFetchedAt: true,
  autoCheckRecalls: true, autoCheckOdometerChecks: true, autoCheckHistoryEvents: true,
  createdAt: true, updatedAt: true,
} as const satisfies Prisma.CarSelect;

export type CarListRow = Prisma.CarGetPayload<{ select: typeof CAR_LIST_SELECT }>;

// Достраивает CarListRow до формы CarWithParsed для переиспользования общих
// компонентов/типов — поля, которых нет в CAR_LIST_SELECT, получают пустые
// заглушки (компоненты списков их не читают; единственное реальное
// изображение показывается через /api/cars/[id]/thumbnail по car.id).
export function parseCarListItem(car: CarListRow): CarWithParsed {
  return {
    ...car,
    images: [],
    features: [],
    damage: [],
    description: null,
    autocheckUrl: null,
    reportFileName: null,
    reportFileType: null,
  };
}

export function safeParseArray(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Поля, которые можно передать при создании/обновлении машины через API.
// images/features/damage приходят как обычные массивы в JSON-запросе и
// сериализуются в строки перед записью в БД.
export type CarInput = {
  vin?: string;
  title?: string;
  year?: string;
  make?: string;
  model?: string;
  trim?: string;
  mileage?: string;
  transmission?: string;
  drivetrain?: string;
  engine?: string;
  body?: string;
  exteriorColor?: string;
  interiorColor?: string;
  location?: string;
  price?: string;
  mmr?: string;
  damage?: string[];
  features?: string[];
  images?: string[];
  description?: string;
  notes?: string | null;
  autocheckUrl?: string;
  sourceUrl?: string;
  status?: string;
  // Забиваются руками на странице /expenses. expensesNotes — вольный текст,
  // expensesTotal — сумма, которую Gemini считает из этого текста
  // (см. /api/cars/[id]/expenses-total).
  expensesNotes?: string | null;
  expensesTotal?: number | null;
  soldPrice?: number | null;
  // Расширение иногда присылает эти поля вместо sourceUrl — принимаем и их,
  // но в базу они не пишутся напрямую (см. normalizeCarInput).
  pageUrl?: string;
};

// Прибираем "сырые" данные от расширения перед сохранением: берём только
// известные Prisma-схеме поля (у расширения бывают свои служебные поля вроде
// id/source/pageUrl, которые `prisma.car.create()` не примет) и приводим
// разночтения в названиях (pageUrl -> sourceUrl).
const ALLOWED_KEYS = [
  "vin", "title", "year", "make", "model", "trim", "mileage",
  "transmission", "drivetrain", "engine", "body",
  "exteriorColor", "interiorColor", "location", "price", "mmr",
  "damage", "features", "images", "description", "notes", "autocheckUrl",
  "sourceUrl", "status", "expensesNotes", "expensesTotal", "soldPrice",
] as const;

export function normalizeCarInput(raw: Record<string, unknown>): CarInput {
  const input = { ...raw } as Record<string, unknown>;
  if (!input.sourceUrl && typeof input.pageUrl === "string") {
    input.sourceUrl = input.pageUrl;
  }
  const clean: Record<string, unknown> = {};
  for (const key of ALLOWED_KEYS) {
    if (input[key] !== undefined) clean[key] = input[key];
  }
  return clean as CarInput;
}

export function serializeCarInput(input: CarInput) {
  return {
    ...input,
    damage: input.damage ? JSON.stringify(input.damage) : undefined,
    features: input.features ? JSON.stringify(input.features) : undefined,
    images: input.images ? JSON.stringify(input.images) : undefined,
  };
}

// "Удаление" машины из CarTable на самом деле архивирует её (см. DELETE
// /api/cars/[id]) — строка остаётся в БД со статусом "archive" вместо того,
// чтобы правда исчезнуть. Из обычных списков (дашборд, анализ, сравнение,
// /api/cars) archive-машины исключены фильтром по статусу; посмотреть их
// может только админ на /admin (см. lib/admin-archived-cars.ts).
export const ARCHIVE_STATUS = "archive";

// Данные для перевода машины в архив: базовые поля (марка/модель/VIN/год/...),
// MMR, цены (price/soldPrice), спрос (FbInquiry — отдельная таблица, её
// вообще не трогаем при архивации, см. DELETE /api/cars/[id]) и комментарий
// ИИ (aiComment) остаются. Стирается только остальная "детальная" AI/AutoCheck
// начинка, полное описание, файл отчёта, заметки по расходам. firstImage —
// не более одного элемента (первое фото машины, взятое до архивации).
export function buildArchiveUpdate(firstImage: string[]) {
  return {
    status: ARCHIVE_STATUS,
    images: JSON.stringify(firstImage),
    damage: "[]",
    features: "[]",
    description: null,
    reportFileName: null,
    reportFileType: null,
    reportFileData: null,
    hasReport: false,
    hasAutoCheck: false,
    autoCheckVin: null,
    autoCheckClass: null,
    autoCheckAge: null,
    autoCheckLastState: null,
    autoCheckTitleNumber: null,
    autoCheckOwnerStartDate: null,
    autoCheckLastEventDate: null,
    autoCheckOdometer: null,
    autoCheckOdometerDate: null,
    autoCheckRecordCount: null,
    autoCheckProblems: Prisma.DbNull,
    autoCheckRecalls: Prisma.DbNull,
    autoCheckOdometerChecks: Prisma.DbNull,
    autoCheckHistoryEvents: Prisma.DbNull,
    autoCheckFetchedAt: null,
    aiTitleStatus: null,
    aiOpenComplaints: null,
    aiOwnersCount: null,
    aiMinBid: null,
    aiMaxBid: null,
    aiPurchaseFee: null,
    aiTargetPrice: null,
    aiSaleFee: null,
    aiNetProceeds: null,
    aiExpectedProfit: null,
    aiRiskLevel: null,
    aiAnalyzedAt: null,
    expensesNotes: null,
    expensesTotal: 0,
    soldAt: null,
    listedAt: null,
  } satisfies Prisma.CarUpdateManyMutationInput;
}