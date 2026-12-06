-- The SMS job is inserted with its row in one transaction: no row waits for a job any more.
ALTER TABLE "SmsMessage" DROP COLUMN "jobId";
