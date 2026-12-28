-- Two reasons of one kind of the same business are put off separately.
ALTER TABLE "PlatformSnooze" DROP CONSTRAINT "PlatformSnooze_pkey",
ADD CONSTRAINT "PlatformSnooze_pkey" PRIMARY KEY ("subjectId", "reason", "marker");

-- SMS of a day for the platform activity.
CREATE INDEX "SmsMessage_sentAt_idx" ON "SmsMessage"("sentAt");
