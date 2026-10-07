import type { CarWithParsed } from "@/lib/car";
import {
  asAutoCheckProblems,
  asAutoCheckRecalls,
  getFlaggedProblems,
  getMileageDiscrepancy,
} from "@/lib/autocheck";

// Полоса AutoCheck в карточке машины (VehicleCard): в свёрнутом виде — короткие
// флажки, в развёрнутом — полный текст по пунктам. Пункты строятся так:
//  - есть ИИ-анализ (aiComment) — из его фактов: анализ уже прочитал отчёт и
//    проверил факты, строки в aiComment разделены " • " (см. lib/gemini.ts);
//  - иначе — из структурированных полей AutoCheck, которые прислало расширение.
// Категория и важность определяются по ключевым словам (en/ru/es — язык
// aiComment совпадает с языком интерфейса).

export type AutoCheckSeverity = "high" | "medium" | "info";
export type AutoCheckCategory = "accidents" | "recalls" | "title" | "damage" | "odometer" | "owners" | "other";

export type AutoCheckItem = {
  category: AutoCheckCategory;
  // Подпись строки в развёрнутом виде — null значит "взять перевод категории".
  label: string | null;
  summary: string; // текст флажка в свёрнутом виде
  severity: AutoCheckSeverity;
  text: string; // полный текст в развёрнутом виде
};

export type AutoCheckStrip = {
  // issues — есть high/medium пункты; clean — отчёт/анализ есть, проблем нет;
  // none — ни отчёта, ни анализа.
  tone: "issues" | "clean" | "none";
  cleanTitle: boolean;
  items: AutoCheckItem[];
};

const CATEGORY_RULES: { category: AutoCheckCategory; re: RegExp; severity: AutoCheckSeverity }[] = [
  { category: "accidents", re: /accident|collision|crash|авари|дтп|столкнов|accidente|colisi[oó]n|choque/i, severity: "high" },
  { category: "recalls", re: /recall|отзыв|revisi[oó]n|llamad[ao] a revisi|retiro/i, severity: "high" },
  { category: "title", re: /title|salvage|rebuilt|flood|lemon|титул|тайтл|t[ií]tulo|inundaci|salvamento/i, severity: "high" },
  { category: "damage", re: /damage|frame|airbag|scratch|dent|scrap|повреж|рам[аеы]\b|подушк|царап|вмят|da[ñn]o|rayad|abolladur|bolsa de aire|chasis/i, severity: "medium" },
  { category: "odometer", re: /odometer|mileage|\bmi\b|miles|пробег|одометр|kilometraje|millaje|od[oó]metro/i, severity: "info" },
  { category: "owners", re: /owner|владел|propietari|due[ñn]o/i, severity: "info" },
];

// "No accidents reported", "без аварий", "sin accidentes", "clean title" — факт
// про категорию есть, но он хороший, поэтому не флажок-тревога.
const NEGATED = /\bno\b|\bnone\b|without|clean|без\s|нет\s|не\s(было|зафикс|обнаруж)|чист|\bsin\s|ning[uú]n|limpio|\b0\s/i;
// Признаки скрученного/неверного пробега — это уже не справка, а риск.
const ODOMETER_RISK = /rollback|discrep|\btmu\b|exceeds|not actual|скру|расхожд|несоответ|discrepan|alterad/i;

function classify(text: string, flagged: boolean): { category: AutoCheckCategory; severity: AutoCheckSeverity } {
  const rule = CATEGORY_RULES.find((r) => r.re.test(text));
  if (!rule) return { category: "other", severity: "info" };
  if (rule.category === "odometer") {
    return { category: "odometer", severity: ODOMETER_RISK.test(text) || flagged ? "high" : "info" };
  }
  if (!flagged && NEGATED.test(text)) return { category: rule.category, severity: "info" };
  return { category: rule.category, severity: rule.severity };
}

const SUMMARY_MAX = 34;

function shorten(text: string): string {
  return text.length > SUMMARY_MAX ? text.slice(0, SUMMARY_MAX - 1).trimEnd() + "…" : text;
}

const SEVERITY_ORDER: Record<AutoCheckSeverity, number> = { high: 0, medium: 1, info: 2 };

function fromAiComment(comment: string): AutoCheckItem[] {
  return comment
    .split(/\s*•\s*|\n+/)
    .map((fact) => fact.trim())
    .filter(Boolean)
    .map((fact) => {
      const { category, severity } = classify(fact, false);
      return { category, label: null, summary: shorten(fact), severity, text: fact };
    });
}

function fromAutoCheck(car: CarWithParsed): AutoCheckItem[] {
  const items: AutoCheckItem[] = [];
  const problems = asAutoCheckProblems(car.autoCheckProblems) ?? {};
  const recalls = asAutoCheckRecalls(car.autoCheckRecalls);

  for (const key of getFlaggedProblems(car)) {
    const value = String(problems[key]);
    // Категорию ищем и по названию пункта, и по значению: у Snapshot Report
    // (Manheim) "Score Negative Factors" -> "Title brand or other problem, Frame".
    const classified = classify(`${key} ${value}`, true);
    const category = classified.category;
    // "Information Reported" — справочные записи (залог, дубликат title и т.п.),
    // это повод посмотреть, но не красный флаг.
    const severity = /information reported/i.test(value) ? "medium" : classified.severity;
    const text = category === "recalls" && recalls.length
      ? recalls.map((r) => [r.date, r.description].filter(Boolean).join(" — ")).join("; ")
      : value;
    items.push({ category, label: key, summary: shorten(value), severity, text });
  }

  const diff = getMileageDiscrepancy(car);
  if (car.autoCheckOdometer !== null) {
    const reading = `${car.autoCheckOdometer.toLocaleString()} mi${car.autoCheckOdometerDate ? ` (${car.autoCheckOdometerDate})` : ""}`;
    items.push({
      category: "odometer",
      label: null,
      summary: reading,
      severity: diff !== null ? "medium" : "info",
      text: diff !== null ? `${reading} — ±${diff.toLocaleString()} mi vs. listing` : reading,
    });
  }
  return items;
}

function hasCleanTitleFact(items: AutoCheckItem[]): boolean {
  return items.some((i) => i.category === "title" && i.severity === "info");
}

export function buildAutoCheckStrip(car: CarWithParsed, cleanTitleFromReport: boolean): AutoCheckStrip {
  const items = car.aiComment ? fromAiComment(car.aiComment) : car.hasAutoCheck ? fromAutoCheck(car) : [];
  items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const hasIssues = items.some((i) => i.severity !== "info");
  const hasSource = Boolean(car.aiComment) || car.hasAutoCheck;
  return {
    tone: hasIssues ? "issues" : hasSource ? "clean" : "none",
    cleanTitle: cleanTitleFromReport || hasCleanTitleFact(items),
    items,
  };
}
