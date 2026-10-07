// Общая логика для структурированных данных AutoCheck (car.autoCheck* поля
// в схеме, см. prisma/schema.prisma) — используется и в списке машин
// (значок/бейдж), и на странице /compare (риск-флаги).

// Ключи и значения — как в самом отчёте на странице "Vehicle History at a
// Glance" (например "State Title Brand": "Clean", "Open Recall Check":
// "2 Open Recall(s)") — см. content-scripts/autocheck.js в
// auction-to-marketplace, scrapeProblems(). Отчёт НИКОГДА не пишет буквально
// "Yes"/"No" для этих пунктов, поэтому "проблемность" определяется по
// isFlaggedValue ниже (по белому списку "всё в порядке"-формулировок), а не
// по конкретному слову.
export type AutoCheckProblems = Record<string, string>;

export interface AutoCheckCar {
    hasAutoCheck: boolean;
    autoCheckOdometer: number | null;
    autoCheckProblems: unknown; // Prisma.JsonValue из БД — сужаем через asAutoCheckProblems
    mileage: string | null;
}

export function asAutoCheckProblems(value: unknown): AutoCheckProblems | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as AutoCheckProblems;
}

// Детальные разделы отчёта (scrapeRecalls/scrapeOdometerChecks/
// scrapeHistoryEvents в content-scripts/autocheck.js) — необязательные,
// старые записи (до добавления этих полей) их не имеют.
export interface AutoCheckRecall {
    date: string;
    type: string;
    number: string;
    description: string;
}

export interface AutoCheckOdometerCheck {
    title: string;
    result: string;
}

// Ключи — названия колонок таблицы событий отчёта, берутся динамически со
// страницы (см. scrapeHistoryEvents), поэтому набор ключей не фиксирован.
export type AutoCheckHistoryEvent = Record<string, string>;

function asObjectArray<T>(value: unknown): T[] {
    if (!Array.isArray(value)) return [];
    return value.filter((v) => v && typeof v === "object") as T[];
}

export const asAutoCheckRecalls = (value: unknown): AutoCheckRecall[] => asObjectArray<AutoCheckRecall>(value);
export const asAutoCheckOdometerChecks = (value: unknown): AutoCheckOdometerCheck[] => asObjectArray<AutoCheckOdometerCheck>(value);
export const asAutoCheckHistoryEvents = (value: unknown): AutoCheckHistoryEvent[] => asObjectArray<AutoCheckHistoryEvent>(value);

// Формулировки AutoCheck для "с этим пунктом всё в порядке" — если значение
// НЕ подходит ни под одну из них, считаем пункт проблемным (например "2 Open
// Recall(s)" не подходит ни под одну и потому флагуется). Whitelist надёжнее
// blacklist'а конкретных "плохих" слов, потому что мы не знаем заранее все
// формулировки проблем, а список "всё чисто" короткий и стабильный.
const OK_VALUE_PATTERNS = [
    /^clean$/i,
    /^no$/i,
    /^no issues?( reported)?$/i,
    /^no .*available$/i, // "No CPO Info Available"
    /^not applicable$/i,
    /^n\/a$/i,
    // Snapshot Report (Manheim): "Accident Check - OK", "Vehicle Usage Check -
    // Personal Use", "AutoCheck Buyback Protection - Qualifies".
    /^ok$/i,
    /^personal use$/i,
    /^qualifies$/i,
];

function isFlaggedValue(value: string): boolean {
    const v = value.trim();
    if (!v) return false;
    return !OK_VALUE_PATTERNS.some((re) => re.test(v));
}

// Список пунктов отчёта, отмеченных как проблемные ("Damage or Major damage: Yes" и т.п.).
export function getFlaggedProblems(car: AutoCheckCar): string[] {
    const problems = asAutoCheckProblems(car.autoCheckProblems);
    if (!problems) return [];
    return Object.entries(problems)
        .filter(([, value]) => isFlaggedValue(value))
        .map(([key]) => key);
}

// Расхождение между пробегом, который указал продавец/аукцион (car.mileage),
// и последним пробегом из отчёта AutoCheck — если оно больше порога, это
// само по себе повод насторожиться (скрученный/неверно указанный одометр).
const MILEAGE_DISCREPANCY_THRESHOLD = 1000;

export function getMileageDiscrepancy(car: AutoCheckCar): number | null {
    if (car.autoCheckOdometer === null || car.autoCheckOdometer === undefined) return null;
    const sellerMileage = Number(car.mileage);
    if (!car.mileage || !Number.isFinite(sellerMileage)) return null;
    const diff = Math.abs(sellerMileage - car.autoCheckOdometer);
    return diff >= MILEAGE_DISCREPANCY_THRESHOLD ? diff : null;
}

// Чистый тайтл ("State Title Brand": "Clean") — самый важный сигнал для
// перекупа: битые/солважные тайтлы убивают цену перепродажи, а открытые
// отзывные кампании и т.п. — нет (бесплатно чинятся у дилера). Поэтому при
// чистом тайтле бейдж в таблице всегда зелёный, даже если есть recall'ы или
// расхождение пробега.
//
// В коротком отчёте ADESA ("Summary Report") карточки "State Title Brand"
// нет — там плоский список Yes/No ("...title problem(s) reported: No"). Тогда
// чистым считаем тайтл, если есть пункты про title и у всех ответ "No".
export function hasCleanTitle(car: AutoCheckCar): boolean {
    const problems = asAutoCheckProblems(car.autoCheckProblems);
    if (!problems) return false;
    const titleBrand = problems["State Title Brand"];
    if (typeof titleBrand === "string") return /^clean$/i.test(titleBrand.trim());
    // Snapshot Report (Manheim): "Major State Title Brand Check": "OK".
    const majorBrandCheck = problems["Major State Title Brand Check"];
    if (typeof majorBrandCheck === "string") return /^ok$/i.test(majorBrandCheck.trim());

    const titleChecks = Object.entries(problems).filter(([key]) => /title/i.test(key));
    return titleChecks.length > 0 && titleChecks.every(([, value]) => /^(no|clean)$/i.test(String(value).trim()));
}

// true, если машину стоит пометить как рискованную: хоть один "Yes" в
// autoCheckProblems, либо заметное расхождение пробега с отчётом — но
// чистый тайтл всегда перевешивает и даёт зелёный бейдж.
export function isAutoCheckRisky(car: AutoCheckCar): boolean {
    if (!car.hasAutoCheck) return false;
    if (hasCleanTitle(car)) return false;
    return getFlaggedProblems(car).length > 0 || getMileageDiscrepancy(car) !== null;
}
