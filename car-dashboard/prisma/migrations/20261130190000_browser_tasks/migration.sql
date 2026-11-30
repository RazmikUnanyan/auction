-- CreateTable
CREATE TABLE "browser_contexts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "browser_contexts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "browser_tasks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "proxies" BOOLEAN NOT NULL DEFAULT false,
    "sessionId" TEXT,
    "result" JSONB,
    "error" TEXT,
    "source" TEXT NOT NULL DEFAULT 'user',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "browser_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "browser_contexts_userId_key" ON "browser_contexts"("userId");

-- CreateIndex
CREATE INDEX "browser_tasks_userId_status_idx" ON "browser_tasks"("userId", "status");

