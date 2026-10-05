-- AlterTable
ALTER TABLE "User" ADD COLUMN     "fbc" TEXT,
ADD COLUMN     "fbp" TEXT,
ADD COLUMN     "firstLotEventSentAt" TIMESTAMP(3),
ADD COLUMN     "signupIp" TEXT,
ADD COLUMN     "signupUa" TEXT,
ADD COLUMN     "utmCampaign" TEXT,
ADD COLUMN     "utmContent" TEXT,
ADD COLUMN     "utmSource" TEXT,
ADD COLUMN     "utmTerm" TEXT;

-- Backfill: у тех, кто уже добавлял машины, "первый лот" давно в прошлом —
-- не шлём им FirstLotAdded на следующем лоте.
UPDATE "User" u
SET "firstLotEventSentAt" = c."firstCarAt"
FROM (SELECT "userId", MIN("createdAt") AS "firstCarAt" FROM "Car" GROUP BY "userId") c
WHERE c."userId" = u."id";
