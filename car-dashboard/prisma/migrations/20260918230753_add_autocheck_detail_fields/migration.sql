-- AlterTable
ALTER TABLE "Car" ADD COLUMN     "autoCheckHistoryEvents" JSONB,
ADD COLUMN     "autoCheckOdometerChecks" JSONB,
ADD COLUMN     "autoCheckRecalls" JSONB;
