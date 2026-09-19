-- CreateTable
CREATE TABLE "FbInquiry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "buyerName" TEXT,
    "listingTitle" TEXT,
    "lastMessage" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FbInquiry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FbInquiry_userId_idx" ON "FbInquiry"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "FbInquiry_carId_threadId_key" ON "FbInquiry"("carId", "threadId");

-- AddForeignKey
ALTER TABLE "FbInquiry" ADD CONSTRAINT "FbInquiry_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE;
