-- AlterTable
ALTER TABLE "Car" ADD COLUMN     "hasReport" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: проставляем hasReport для машин, у которых отчёт уже загружен.
UPDATE "Car" SET "hasReport" = true WHERE "reportFileData" IS NOT NULL;
