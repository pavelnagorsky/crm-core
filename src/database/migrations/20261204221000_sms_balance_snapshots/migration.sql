-- The remaining amount the SMS service reported on a day, to forecast how long it lasts.
CREATE TABLE "SmsBalanceSnapshot" (
    "connectionId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "credits" DECIMAL(14,4) NOT NULL,

    CONSTRAINT "SmsBalanceSnapshot_pkey" PRIMARY KEY ("connectionId","day")
);

-- AddForeignKey
ALTER TABLE "SmsBalanceSnapshot" ADD CONSTRAINT "SmsBalanceSnapshot_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "SmsConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
