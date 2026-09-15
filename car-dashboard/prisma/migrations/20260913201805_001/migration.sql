-- CreateTable
CREATE TABLE "Car" (
    "id" TEXT NOT NULL,
    "vin" TEXT,
    "title" TEXT,
    "year" TEXT,
    "make" TEXT,
    "model" TEXT,
    "trim" TEXT,
    "mileage" TEXT,
    "transmission" TEXT,
    "drivetrain" TEXT,
    "engine" TEXT,
    "body" TEXT,
    "exteriorColor" TEXT,
    "interiorColor" TEXT,
    "location" TEXT,
    "price" TEXT,
    "mmr" TEXT,
    "damage" TEXT DEFAULT '[]',
    "features" TEXT DEFAULT '[]',
    "images" TEXT NOT NULL DEFAULT '[]',
    "description" TEXT,
    "autocheckUrl" TEXT,
    "sourceUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Car_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Car_vin_key" ON "Car"("vin");
