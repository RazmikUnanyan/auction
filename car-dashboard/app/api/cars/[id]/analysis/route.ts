import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Убирает сохранённый результат ИИ-анализа для этой машины (не удаляет
// саму машину) — используется кнопкой "Удалить" в таблице результатов на
// странице /analysis.
export async function DELETE(
    _req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    await prisma.car.update({
        where: { id },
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
    return NextResponse.json({ ok: true });
}