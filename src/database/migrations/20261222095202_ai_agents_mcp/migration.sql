-- CreateEnum
CREATE TYPE "OAuthClientKind" AS ENUM ('CIMD', 'DCR');

-- CreateEnum
CREATE TYPE "AiConnectionKind" AS ENUM ('BRAND', 'PLATFORM');

-- CreateEnum
CREATE TYPE "AiAccessLevel" AS ENUM ('READ', 'WRITE');

-- CreateTable
CREATE TABLE "OAuthClient" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "redirectUris" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthAuthorizationRequest" (
    "id" TEXT NOT NULL,
    "clientId" VARCHAR(512) NOT NULL,
    "clientName" VARCHAR(200) NOT NULL,
    "clientKind" "OAuthClientKind" NOT NULL,
    "redirectUri" VARCHAR(2048) NOT NULL,
    "state" VARCHAR(1024),
    "codeChallenge" VARCHAR(128) NOT NULL,
    "resource" VARCHAR(512) NOT NULL,
    "userId" TEXT,
    "choice" JSONB,
    "codeHash" VARCHAR(64),
    "consumedAt" TIMESTAMP(3),
    "connectionId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthAuthorizationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "AiConnectionKind" NOT NULL,
    "brandId" TEXT,
    "level" "AiAccessLevel" NOT NULL,
    "clientId" VARCHAR(512) NOT NULL,
    "clientName" VARCHAR(200) NOT NULL,
    "redirectHost" VARCHAR(255) NOT NULL,
    "refreshTokenHash" VARCHAR(64) NOT NULL,
    "previousRefreshTokenHash" VARCHAR(64),
    "rotatedAt" TIMESTAMP(3) NOT NULL,
    "refreshExpiresAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "AiConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiConnectionLocation" (
    "connectionId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,

    CONSTRAINT "AiConnectionLocation_pkey" PRIMARY KEY ("connectionId","locationId")
);

-- CreateTable
CREATE TABLE "AssistantToolCall" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "brandId" TEXT,
    "clientName" VARCHAR(200) NOT NULL,
    "tool" VARCHAR(64) NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "errorCode" VARCHAR(64),
    "targetId" TEXT,
    "details" VARCHAR(500),
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantToolCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageDaily" (
    "day" DATE NOT NULL,
    "brandId" TEXT NOT NULL,
    "clientName" VARCHAR(200) NOT NULL,
    "tool" VARCHAR(64) NOT NULL,
    "calls" INTEGER NOT NULL,
    "errors" INTEGER NOT NULL,

    CONSTRAINT "AiUsageDaily_pkey" PRIMARY KEY ("day","brandId","clientName","tool")
);

-- CreateIndex
CREATE INDEX "OAuthClient_createdAt_idx" ON "OAuthClient"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthAuthorizationRequest_codeHash_key" ON "OAuthAuthorizationRequest"("codeHash");

-- CreateIndex
CREATE INDEX "OAuthAuthorizationRequest_expiresAt_idx" ON "OAuthAuthorizationRequest"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiConnection_refreshTokenHash_key" ON "AiConnection"("refreshTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "AiConnection_previousRefreshTokenHash_key" ON "AiConnection"("previousRefreshTokenHash");

-- CreateIndex
CREATE INDEX "AiConnection_brandId_revokedAt_idx" ON "AiConnection"("brandId", "revokedAt");

-- CreateIndex
CREATE INDEX "AiConnection_userId_revokedAt_idx" ON "AiConnection"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "AiConnection_kind_revokedAt_idx" ON "AiConnection"("kind", "revokedAt");

-- CreateIndex
CREATE INDEX "AiConnectionLocation_locationId_idx" ON "AiConnectionLocation"("locationId");

-- CreateIndex
CREATE INDEX "AssistantToolCall_connectionId_createdAt_idx" ON "AssistantToolCall"("connectionId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantToolCall_createdAt_idx" ON "AssistantToolCall"("createdAt");

-- CreateIndex
CREATE INDEX "AiUsageDaily_day_idx" ON "AiUsageDaily"("day");

-- AddForeignKey
ALTER TABLE "OAuthAuthorizationRequest" ADD CONSTRAINT "OAuthAuthorizationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthAuthorizationRequest" ADD CONSTRAINT "OAuthAuthorizationRequest_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "AiConnection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConnection" ADD CONSTRAINT "AiConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConnection" ADD CONSTRAINT "AiConnection_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConnectionLocation" ADD CONSTRAINT "AiConnectionLocation_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "AiConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiConnectionLocation" ADD CONSTRAINT "AiConnectionLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantToolCall" ADD CONSTRAINT "AssistantToolCall_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "AiConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageDaily" ADD CONSTRAINT "AiUsageDaily_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
