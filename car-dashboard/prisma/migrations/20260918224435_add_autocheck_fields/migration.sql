-- AlterTable
ALTER TABLE "Car" ADD COLUMN     "autoCheckAge" TEXT,
ADD COLUMN     "autoCheckClass" TEXT,
ADD COLUMN     "autoCheckFetchedAt" TIMESTAMP(3),
ADD COLUMN     "autoCheckLastEventDate" TEXT,
ADD COLUMN     "autoCheckLastState" TEXT,
ADD COLUMN     "autoCheckOdometer" INTEGER,
ADD COLUMN     "autoCheckOdometerDate" TEXT,
ADD COLUMN     "autoCheckOwnerStartDate" TEXT,
ADD COLUMN     "autoCheckProblems" JSONB,
ADD COLUMN     "autoCheckRecordCount" INTEGER,
ADD COLUMN     "autoCheckTitleNumber" TEXT,
ADD COLUMN     "autoCheckVin" TEXT,
ADD COLUMN     "hasAutoCheck" BOOLEAN NOT NULL DEFAULT false;
