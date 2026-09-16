-- AlterTable
ALTER TABLE "Car" DROP COLUMN "expenses",
ADD COLUMN     "expensesNotes" TEXT,
ADD COLUMN     "expensesTotal" DOUBLE PRECISION DEFAULT 0;
