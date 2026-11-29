-- Group posting per car from My Cars: a schedule and the chosen groups per
-- Car; group posts now belong to Car instead of FbCar (FbPost was empty).

CREATE TABLE "FbCarShare" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "frequency" TEXT NOT NULL DEFAULT 'every_3_days',
    "daysOfWeek" INTEGER[],
    "windowStart" INTEGER NOT NULL DEFAULT 540,
    "windowEnd" INTEGER NOT NULL DEFAULT 1200,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FbCarShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FbCarShare_carId_key" ON "FbCarShare"("carId");
CREATE INDEX "FbCarShare_userId_enabled_idx" ON "FbCarShare"("userId", "enabled");
ALTER TABLE "FbCarShare" ADD CONSTRAINT "FbCarShare_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FbCarShareGroup" (
    "carId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FbCarShareGroup_pkey" PRIMARY KEY ("carId","groupId")
);
CREATE INDEX "FbCarShareGroup_groupId_idx" ON "FbCarShareGroup"("groupId");
ALTER TABLE "FbCarShareGroup" ADD CONSTRAINT "FbCarShareGroup_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FbCarShareGroup" ADD CONSTRAINT "FbCarShareGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "FbGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FbPost" DROP CONSTRAINT "FbPost_carId_fkey";
ALTER TABLE "FbPost" ADD CONSTRAINT "FbPost_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
