-- Review request by SMS: a new event of the «Клиентам» table, off by default.

-- AlterEnum
ALTER TYPE "SmsMessageKind" ADD VALUE 'REVIEW_REQUEST' BEFORE 'TEST';

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN     "smsReviewRequest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "textReviewRequest" VARCHAR(300);
