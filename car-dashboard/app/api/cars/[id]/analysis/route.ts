import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRequestUserId } from "@/lib/auth/request-user";

// Убирает сохранённый результат ИИ-анализа для этой машины (не удаляет
// саму машину) — используется кнопкой "Удалить" в таблице результатов на
// странице /analysis.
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
        data: {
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
            aiComment: null,
            aiAnalyzedAt: null,
        },
    });
    if (result.count === 0) {
        return NextResponse.json({ error: "not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
}
