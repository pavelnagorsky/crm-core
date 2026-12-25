-- AlterEnum
ALTER TYPE "SubscriptionEventType" ADD VALUE 'AI_LIMIT_CHANGED';

-- AlterEnum
ALTER TYPE "StaffNotificationKind" ADD VALUE 'AI_NOTICE';

-- CreateEnum
CREATE TYPE "AiNoticeKind" AS ENUM ('REQUESTS_LOW', 'REQUESTS_OVER');

-- CreateTable
CREATE TABLE "AiNotice" (
    "brandId" TEXT NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "kind" "AiNoticeKind" NOT NULL,
    "subject" VARCHAR(40) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiNotice_pkey" PRIMARY KEY ("brandId","feature","kind","subject")
);

-- AddForeignKey
ALTER TABLE "AiNotice" ADD CONSTRAINT "AiNotice_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
