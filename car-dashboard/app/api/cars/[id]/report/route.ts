import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Загрузка файла отчёта: {fileName, fileType, dataBase64} в JSON.
// Файл читается на клиенте через FileReader.readAsDataURL и base64-часть
// отправляется сюда — без multipart, чтобы не тащить лишние зависимости.
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const { fileName, fileType, dataBase64 } = await req.json();

    if (!dataBase64) {
        return NextResponse.json({ error: "dataBase64 обязателен" }, { status: 400 });
    }

    const result = await prisma.car.updateMany({
        where: { id, userId },
        data: {
            reportFileName: fileName || "report",
            reportFileType: fileType || "application/octet-stream",
            reportFileData: dataBase64,
            hasReport: true,
        },
    });
    if (result.count === 0) {
        return NextResponse.json({ error: "not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
}

// Отдаёт сохранённый файл отчёта с правильным Content-Type, чтобы браузер
// сразу открыл его (HTML — как страницу, PDF — во встроенном просмотрщике).
export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const car = await prisma.car.findFirst({
        where: { id, userId },
        select: { reportFileData: true, reportFileType: true, reportFileName: true },
    });

    if (!car?.reportFileData) {
        return NextResponse.json({ error: "Файл отчёта не загружен" }, { status: 404 });
    }

    const buffer = Buffer.from(car.reportFileData, "base64");
    return new NextResponse(buffer, {
        headers: {
            "Content-Type": car.reportFileType || "application/octet-stream",
            "Content-Disposition": `inline; filename="${car.reportFileName || "report"}"`,
        },
    });
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const userId = await getRequestUserId(req);
    if (!userId) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const result = await prisma.car.updateMany({
        where: { id, userId },
        data: { reportFileName: null, reportFileType: null, reportFileData: null, hasReport: false },
    });
    if (result.count === 0) {
        return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
}
