/*
  Warnings:

  - You are about to drop the column `analystNotes` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `maxBid` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `minBid` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `openComplaints` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `ownersCount` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `purchaseFee` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `saleFee` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `targetPrice` on the `Car` table. All the data in the column will be lost.
  - You are about to drop the column `titleStatus` on the `Car` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Car" DROP COLUMN "analystNotes",
DROP COLUMN "maxBid",
DROP COLUMN "minBid",
DROP COLUMN "openComplaints",
DROP COLUMN "ownersCount",
DROP COLUMN "purchaseFee",
DROP COLUMN "saleFee",
DROP COLUMN "targetPrice",
DROP COLUMN "titleStatus";
