ALTER TABLE "User" DROP COLUMN "tokenEpoch";
ALTER TABLE "User" ADD COLUMN "sessionsRevokedAt" TIMESTAMP(3);
