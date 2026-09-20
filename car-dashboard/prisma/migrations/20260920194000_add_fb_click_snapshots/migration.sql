-- CreateTable
CREATE TABLE "FbClickSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbClickSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FbClickSnapshot_carId_observedAt_idx" ON "FbClickSnapshot"("carId", "observedAt");

-- CreateIndex
CREATE INDEX "FbClickSnapshot_userId_idx" ON "FbClickSnapshot"("userId");

-- AddForeignKey
ALTER TABLE "FbClickSnapshot" ADD CONSTRAINT "FbClickSnapshot_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
