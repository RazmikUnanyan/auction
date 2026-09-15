-- CreateTable
CREATE TABLE "MarketComp" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "trim" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "vin" TEXT NOT NULL,
    "mileage" INTEGER NOT NULL,
    "mmr" INTEGER NOT NULL,
    "color" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketComp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketComp_vin_key" ON "MarketComp"("vin");

-- CreateIndex
CREATE INDEX "MarketComp_make_model_idx" ON "MarketComp"("make", "model");
