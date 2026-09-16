-- CreateTable
CREATE TABLE "AnalysisSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "bidMarkupOverMmr" INTEGER NOT NULL DEFAULT 1500,
    "targetMarkupOverCost" INTEGER NOT NULL DEFAULT 2500,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalysisSettings_pkey" PRIMARY KEY ("id")
);
