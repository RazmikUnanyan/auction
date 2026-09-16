import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Загрузка файла отчёта: {fileName, fileType, dataBase64} в JSON.
// Файл читается на клиенте через FileReader.readAsDataURL и base64-часть
// отправляется сюда — без multipart, чтобы не тащить лишние зависимости.
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const { fileName, fileType, dataBase64 } = await req.json();

    if (!dataBase64) {
        return NextResponse.json({ error: "dataBase64 обязателен" }, { status: 400 });
    }

    await prisma.car.update({
        where: { id },
        data: {
            reportFileName: fileName || "report",
            reportFileType: fileType || "application/octet-stream",
            reportFileData: dataBase64,
            hasReport: true,
        },
    });

    return NextResponse.json({ ok: true });
}

// Отдаёт сохранённый файл отчёта с правильным Content-Type, чтобы браузер
// сразу открыл его (HTML — как страницу, PDF — во встроенном просмотрщике).
export async function GET(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const car = await prisma.car.findUnique({
        where: { id },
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
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    await prisma.car.update({
        where: { id },
        data: { reportFileName: null, reportFileType: null, reportFileData: null, hasReport: false },
    });
    return NextResponse.json({ ok: true });
}