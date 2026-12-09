-- AlterTable
ALTER TABLE "LoyaltyAccount" ADD COLUMN "expiryReminderSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LoyaltyExpiryReminderRequest" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "response" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyExpiryReminderRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyExpiryReminderRequest_brandId_idempotencyKey_key" ON "LoyaltyExpiryReminderRequest"("brandId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "LoyaltyExpiryReminderRequest" ADD CONSTRAINT "LoyaltyExpiryReminderRequest_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
