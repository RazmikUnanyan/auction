-- Add Car.userId as a nullable column first, backfill it to the admin
-- account, THEN make it required. Adding a required column directly would
-- fail: this table already has rows.
ALTER TABLE "Car" ADD COLUMN "userId" TEXT;

-- Make sure the admin's User row exists (it almost certainly already does,
-- since this account is actively logged in) before backfilling to it.
INSERT INTO "User" ("id", "email", "createdAt")
VALUES (gen_random_uuid()::text, 'razmik.unanyan29@gmail.com', now())
ON CONFLICT ("email") DO NOTHING;

UPDATE "Car"
SET "userId" = (SELECT "id" FROM "User" WHERE "email" = 'razmik.unanyan29@gmail.com')
WHERE "userId" IS NULL;

ALTER TABLE "Car" ALTER COLUMN "userId" SET NOT NULL;

-- DropIndex
DROP INDEX "Car_vin_key";

-- AlterTable
ALTER TABLE "User" ADD COLUMN "apiKeyHash" TEXT;

-- CreateIndex
CREATE INDEX "Car_userId_idx" ON "Car"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Car_userId_vin_key" ON "Car"("userId", "vin");

-- CreateIndex
CREATE UNIQUE INDEX "User_apiKeyHash_key" ON "User"("apiKeyHash");

-- AddForeignKey
ALTER TABLE "Car" ADD CONSTRAINT "Car_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
