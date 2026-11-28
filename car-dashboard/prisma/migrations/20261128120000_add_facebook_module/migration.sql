-- CreateTable
CREATE TABLE "FbAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "storageStateEnc" TEXT,
    "status" TEXT NOT NULL DEFAULT 'needs_login',
    "statusReason" TEXT,
    "checkpointShotUrl" TEXT,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT NOT NULL DEFAULT 'America/Chicago',
    "defaultZip" TEXT,
    "defaultCity" TEXT,
    "defaultCondition" TEXT,
    "defaultFrequency" TEXT NOT NULL DEFAULT 'every_3_days',
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FbAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbCar" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "vin" TEXT NOT NULL,
    "year" INTEGER,
    "make" TEXT,
    "model" TEXT,
    "trim" TEXT,
    "body" TEXT,
    "engine" TEXT,
    "drivetrain" TEXT,
    "fuel" TEXT,
    "transmission" TEXT,
    "price" INTEGER,
    "mileage" INTEGER,
    "zip" TEXT,
    "city" TEXT,
    "condition" TEXT,
    "exteriorColor" TEXT,
    "interiorColor" TEXT,
    "titleStatus" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "description" TEXT,
    "descriptionAi" TEXT,
    "descriptionInputHash" TEXT,
    "marketplaceUrl" TEXT,
    "marketplaceListingId" TEXT,
    "listedAt" TIMESTAMP(3),
    "sourceAuctionCarId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FbCar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbCarPhoto" (
    "id" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "blobUrl" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "FbCarPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbGroup" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fbId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "memberCount" INTEGER,
    "privacy" TEXT,
    "canPost" BOOLEAN,
    "status" TEXT NOT NULL DEFAULT 'active',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "relevance" TEXT,
    "category" TEXT,
    "location" TEXT,
    "reason" TEXT,
    "classifiedBy" TEXT,
    "classifiedNameHash" TEXT,
    "frequency" TEXT NOT NULL DEFAULT 'every_3_days',
    "daysOfWeek" INTEGER[],
    "windowStart" INTEGER NOT NULL DEFAULT 540,
    "windowEnd" INTEGER NOT NULL DEFAULT 1200,
    "maxPerDay" INTEGER NOT NULL DEFAULT 1,
    "lastPostedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FbGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbCarGroupExclusion" (
    "carId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbCarGroupExclusion_pkey" PRIMARY KEY ("carId","groupId")
);

-- CreateTable
CREATE TABLE "FbJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "payload" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "requestedAt" TIMESTAMP(3),
    "plannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "progress" JSONB,
    "result" JSONB,
    "error" TEXT,
    "userMessage" TEXT,
    "screenshotUrl" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FbJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbPost" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "carId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "postUrl" TEXT,
    "screenshotUrl" TEXT,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbVinCache" (
    "vin" TEXT NOT NULL,
    "decoded" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbVinCache_pkey" PRIMARY KEY ("vin")
);

-- CreateTable
CREATE TABLE "FbSelectorOverride" (
    "id" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FbSelectorOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbSelectorHealLog" (
    "id" TEXT NOT NULL,
    "jobId" TEXT,
    "step" TEXT NOT NULL,
    "role" TEXT,
    "name" TEXT,
    "success" BOOLEAN NOT NULL,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbSelectorHealLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FbAiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "purpose" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "cached" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FbAiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FbAccount_userId_key" ON "FbAccount"("userId");

-- CreateIndex
CREATE INDEX "FbCar_userId_status_idx" ON "FbCar"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FbCar_userId_vin_key" ON "FbCar"("userId", "vin");

-- CreateIndex
CREATE INDEX "FbCarPhoto_carId_order_idx" ON "FbCarPhoto"("carId", "order");

-- CreateIndex
CREATE INDEX "FbGroup_userId_enabled_status_idx" ON "FbGroup"("userId", "enabled", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FbGroup_userId_fbId_key" ON "FbGroup"("userId", "fbId");

-- CreateIndex
CREATE UNIQUE INDEX "FbJob_dedupeKey_key" ON "FbJob"("dedupeKey");

-- CreateIndex
CREATE INDEX "FbJob_status_plannedAt_idx" ON "FbJob"("status", "plannedAt");

-- CreateIndex
CREATE INDEX "FbJob_userId_status_idx" ON "FbJob"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FbPost_jobId_key" ON "FbPost"("jobId");

-- CreateIndex
CREATE INDEX "FbPost_carId_idx" ON "FbPost"("carId");

-- CreateIndex
CREATE INDEX "FbPost_groupId_postedAt_idx" ON "FbPost"("groupId", "postedAt");

-- CreateIndex
CREATE INDEX "FbPost_userId_postedAt_idx" ON "FbPost"("userId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FbSelectorOverride_step_key" ON "FbSelectorOverride"("step");

-- CreateIndex
CREATE INDEX "FbSelectorHealLog_createdAt_idx" ON "FbSelectorHealLog"("createdAt");

-- CreateIndex
CREATE INDEX "FbAiUsage_userId_createdAt_idx" ON "FbAiUsage"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "FbAiUsage_createdAt_idx" ON "FbAiUsage"("createdAt");

-- AddForeignKey
ALTER TABLE "FbAccount" ADD CONSTRAINT "FbAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbCar" ADD CONSTRAINT "FbCar_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbCarPhoto" ADD CONSTRAINT "FbCarPhoto_carId_fkey" FOREIGN KEY ("carId") REFERENCES "FbCar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbGroup" ADD CONSTRAINT "FbGroup_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbCarGroupExclusion" ADD CONSTRAINT "FbCarGroupExclusion_carId_fkey" FOREIGN KEY ("carId") REFERENCES "FbCar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbCarGroupExclusion" ADD CONSTRAINT "FbCarGroupExclusion_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "FbGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbPost" ADD CONSTRAINT "FbPost_carId_fkey" FOREIGN KEY ("carId") REFERENCES "FbCar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbPost" ADD CONSTRAINT "FbPost_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "FbGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FbPost" ADD CONSTRAINT "FbPost_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "FbJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

