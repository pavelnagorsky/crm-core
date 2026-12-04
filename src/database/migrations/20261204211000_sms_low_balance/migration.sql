-- Staff were told the SMS balance lasts fewer than 7 days; cleared when it lasts longer again.
ALTER TABLE "SmsConnection" ADD COLUMN "lowBalanceNotifiedAt" TIMESTAMP(3);
