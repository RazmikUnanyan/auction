import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Синглтон-настройки формулы ставок/целевой цены из модалки анализа (components/AnalyzeModal.tsx)
// (см. prisma/schema.prisma: AnalysisSettings, всегда одна строка id=1).
// bidMarkupOverMmr: maxBid = MMR + bidMarkupOverMmr.
// targetMarkupOverCost: targetPrice = maxBid + purchaseFee + targetMarkupOverCost.
const DEFAULTS = { bidMarkupOverMmr: 1500, targetMarkupOverCost: 2500 };

export async function GET() {
    const settings = await prisma.analysisSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1, ...DEFAULTS },
    });
    return NextResponse.json(settings);
}

export async function PATCH(req: NextRequest) {
    const body = await req.json();
    const bidMarkupOverMmr = Number(body.bidMarkupOverMmr);
    const targetMarkupOverCost = Number(body.targetMarkupOverCost);

    if (!Number.isFinite(bidMarkupOverMmr) || bidMarkupOverMmr < 0 || !Number.isFinite(targetMarkupOverCost) || targetMarkupOverCost < 0) {
        return NextResponse.json({ error: "bidMarkupOverMmr and targetMarkupOverCost must be non-negative numbers" }, { status: 400 });
    }

    const data = {
        bidMarkupOverMmr: Math.round(bidMarkupOverMmr),
        targetMarkupOverCost: Math.round(targetMarkupOverCost),
    };
    const settings = await prisma.analysisSettings.upsert({
        where: { id: 1 },
        update: data,
        create: { id: 1, ...data },
    });
    return NextResponse.json(settings);
}
