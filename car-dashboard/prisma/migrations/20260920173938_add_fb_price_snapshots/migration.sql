-- CreateTable
CREATE TABLE "FbPriceSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'extension',
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbPriceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FbPriceSnapshot_carId_observedAt_idx" ON "FbPriceSnapshot"("carId", "observedAt");

-- CreateIndex
CREATE INDEX "FbPriceSnapshot_userId_idx" ON "FbPriceSnapshot"("userId");

-- AddForeignKey
ALTER TABLE "FbPriceSnapshot" ADD CONSTRAINT "FbPriceSnapshot_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
