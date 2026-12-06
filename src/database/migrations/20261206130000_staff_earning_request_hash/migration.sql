-- Client idempotency keys of manual earnings and period corrections: the hash of the first request.
ALTER TABLE "StaffEarning" ADD COLUMN "requestHash" CHAR(64);
