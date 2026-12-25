-- CreateEnum
CREATE TYPE "AssistantActionStatus" AS ENUM ('WAITING', 'RUNNING', 'DONE', 'FAILED', 'DROPPED');

-- CreateTable
CREATE TABLE "AssistantAction" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "tool" VARCHAR(64) NOT NULL,
    "input" JSONB NOT NULL,
    "preview" JSONB NOT NULL,
    "status" "AssistantActionStatus" NOT NULL DEFAULT 'WAITING',
    "result" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssistantAction_requestId_key" ON "AssistantAction"("requestId");

-- CreateIndex
CREATE INDEX "AssistantAction_createdAt_idx" ON "AssistantAction"("createdAt");

-- AddForeignKey
ALTER TABLE "AssistantAction" ADD CONSTRAINT "AssistantAction_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "AssistantRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
