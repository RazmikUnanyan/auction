-- AlterTable
ALTER TABLE "Car" ADD COLUMN     "aiAnalyzedAt" TIMESTAMP(3),
ADD COLUMN     "aiComment" TEXT,
ADD COLUMN     "aiExpectedProfit" DOUBLE PRECISION,
ADD COLUMN     "aiMaxBid" DOUBLE PRECISION,
ADD COLUMN     "aiMinBid" DOUBLE PRECISION,
ADD COLUMN     "aiNetProceeds" DOUBLE PRECISION,
ADD COLUMN     "aiOpenComplaints" TEXT,
ADD COLUMN     "aiOwnersCount" TEXT,
ADD COLUMN     "aiPurchaseFee" DOUBLE PRECISION,
ADD COLUMN     "aiRiskLevel" TEXT,
ADD COLUMN     "aiSaleFee" DOUBLE PRECISION,
ADD COLUMN     "aiTargetPrice" DOUBLE PRECISION,
ADD COLUMN     "aiTitleStatus" TEXT;
