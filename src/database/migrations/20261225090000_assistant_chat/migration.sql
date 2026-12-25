-- CreateEnum
CREATE TYPE "AssistantRequestStatus" AS ENUM ('QUEUED', 'RUNNING', 'STOPPING', 'DONE', 'STOPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "AiFeature" AS ENUM ('TEAM_ASSISTANT');

-- AlterTable
ALTER TABLE "BillingPlan" ADD COLUMN "aiMonthlyRequests" INTEGER;
UPDATE "BillingPlan" SET "aiMonthlyRequests" = 300 WHERE "code" = 'master';
UPDATE "BillingPlan" SET "aiMonthlyRequests" = 1000 WHERE "code" = 'team';
UPDATE "BillingPlan" SET "aiMonthlyRequests" = 3000 WHERE "code" = 'network';

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN "aiMonthlyRequests" INTEGER;

-- AlterTable
ALTER TABLE "BillingSettings" ADD COLUMN "aiDailySpendingLimit" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "AssistantToolCall" ADD COLUMN "userId" TEXT,
ALTER COLUMN "connectionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "AssistantRequest" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" VARCHAR(120) NOT NULL,
    "draftId" INTEGER NOT NULL,
    "text" TEXT,
    "answer" TEXT,
    "choices" TEXT[],
    "clarifies" BOOLEAN NOT NULL DEFAULT false,
    "talkUntil" TIMESTAMP(3),
    "nextIsFree" BOOLEAN NOT NULL DEFAULT false,
    "status" "AssistantRequestStatus" NOT NULL DEFAULT 'QUEUED',
    "period" VARCHAR(10),
    "model" VARCHAR(120),
    "steps" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cost" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "errorCode" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AssistantRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAllowanceUse" (
    "brandId" TEXT NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "period" VARCHAR(10) NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AiAllowanceUse_pkey" PRIMARY KEY ("brandId","feature","period")
);

-- CreateTable
CREATE TABLE "AiSpendingDaily" (
    "day" DATE NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "brandId" TEXT NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cost" DECIMAL(12,6) NOT NULL DEFAULT 0,

    CONSTRAINT "AiSpendingDaily_pkey" PRIMARY KEY ("day","feature","brandId")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssistantRequest_asked_key" ON "AssistantRequest"("userId", "externalId");

-- CreateIndex
CREATE INDEX "AssistantRequest_userId_brandId_createdAt_idx" ON "AssistantRequest"("userId", "brandId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantRequest_brandId_createdAt_idx" ON "AssistantRequest"("brandId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantRequest_status_createdAt_idx" ON "AssistantRequest"("status", "createdAt");

-- One active request of a person: a second question waits for the answer to the first.
CREATE UNIQUE INDEX "AssistantRequest_active_user_key" ON "AssistantRequest"("userId") WHERE "status" IN ('QUEUED', 'RUNNING', 'STOPPING');

-- AddForeignKey
ALTER TABLE "AssistantRequest" ADD CONSTRAINT "AssistantRequest_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantRequest" ADD CONSTRAINT "AssistantRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAllowanceUse" ADD CONSTRAINT "AiAllowanceUse_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
