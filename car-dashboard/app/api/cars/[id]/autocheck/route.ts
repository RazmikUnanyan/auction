import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// CORS открыт (и с preflight под POST+JSON), потому что этот эндпоинт
// вызывает браузерное расширение прямо со страницы отчёта AutoCheck
// (другой origin) после того, как распарсит её. Authorization в
// Allow-Headers — под API-ключ расширения (см. lib/auth/api-key.ts), без
// него браузер срежет заголовок на preflight-запросе.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: CORS_HEADERS });
}

// Тело запроса — структурированные поля, которые расширение вытащило со
// страницы отчёта AutoCheck (см. content-scripts/autocheck.js в
// auction-to-marketplace). problems — объект { "Название пункта": "Yes"/"No" },
// формулировки как в самом отчёте.
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
    }

    const { id } = await params;
    const data = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    console.log("[autocheck] payload received for car", id, data);
    if (!data) {
        return NextResponse.json({ error: "invalid JSON body" }, { status: 400, headers: CORS_HEADERS });
    }

    const existing = await prisma.car.findFirst({ where: { id, userId }, select: { id: true } });
    if (!existing) {
        console.warn("[autocheck] car not found:", id);
        return NextResponse.json({ error: "not found" }, { status: 404, headers: CORS_HEADERS });
    }

    const toInt = (v: unknown): number | null => {
        const n = Number(v);
        return v !== undefined && v !== null && v !== "" && Number.isFinite(n) ? Math.round(n) : null;
    };
    const toStr = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
    const toArr = (v: unknown): Prisma.InputJsonValue[] | undefined => (Array.isArray(v) ? (v as Prisma.InputJsonValue[]) : undefined);

    // reportHtml — base64 полного HTML страницы отчёта, захваченный расширением
    // прямо из залогиненной вкладки (см. captureReportHtml() в
    // content-scripts/autocheck.js). Сервер не может скачать это сам: у
    // CarMax /autocheck/{VIN} без авторизованной сессии отдаёт пустую
    // SPA-страницу, а не содержимое отчёта. Сохраняем через те же поля, что
    // и ручная загрузка файла (см. app/api/cars/[id]/report/route.ts), чтобы
    // /api/analyze подхватил текст отчёта без ручных действий пользователя.
    const reportHtml = typeof data.reportHtml === "string" && data.reportHtml ? data.reportHtml : null;

    try {
        const updated = await prisma.car.update({
            where: { id },
            data: {
                hasAutoCheck: true,
                autoCheckVin: toStr(data.vin),
                autoCheckClass: toStr(data.carClass),
                autoCheckAge: toStr(data.vehicleAge),
                autoCheckLastState: toStr(data.lastState),
                autoCheckTitleNumber: toStr(data.titleNumber),
                autoCheckOwnerStartDate: toStr(data.ownerStartDate),
                autoCheckLastEventDate: toStr(data.lastEventDate),
                autoCheckOdometer: toInt(data.odometer),
                autoCheckOdometerDate: toStr(data.odometerDate),
                autoCheckRecordCount: toInt(data.recordCount),
                autoCheckProblems: data.problems && typeof data.problems === "object" ? data.problems : undefined,
                autoCheckRecalls: toArr(data.recalls),
                autoCheckOdometerChecks: toArr(data.odometerChecks),
                autoCheckHistoryEvents: toArr(data.historyEvents),
                autoCheckFetchedAt: new Date(),
                ...(reportHtml
                    ? {
                          hasReport: true,
                          reportFileName: `AutoCheck_${toStr(data.vin) ?? id}.html`,
                          reportFileType: "text/html",
                          reportFileData: reportHtml,
                      }
                    : {}),
            },
        });
        console.log("[autocheck] saved for car", id);
        return NextResponse.json({ ok: true, id: updated.id }, { headers: CORS_HEADERS });
    } catch (err) {
        console.error("[autocheck] save failed for car", id, err);
        return NextResponse.json({ error: String(err) }, { status: 500, headers: CORS_HEADERS });
    }
}
