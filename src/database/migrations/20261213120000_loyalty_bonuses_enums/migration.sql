-- Loyalty stage 2, bonuses (docs/loyalty-stage2-api.md, section 1): new enum values. They go in their
-- own migration: a value added in a transaction cannot be used in it, and the next migration builds
-- CHECKs and a partial index on them.

ALTER TYPE "AuditEntity" ADD VALUE 'BONUS_PROGRAM';

ALTER TYPE "AuditEvent" ADD VALUE 'BONUS_PROGRAM_UPDATED';
ALTER TYPE "AuditEvent" ADD VALUE 'BONUS_ADJUSTED';
ALTER TYPE "AuditEvent" ADD VALUE 'BONUS_EXPIRED';

ALTER TYPE "LoyaltyAccountType" ADD VALUE 'BONUS';

ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'EARN';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'WELCOME';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'REFERRAL';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'GRANT';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'DEDUCT';

ALTER TYPE "PaymentMethod" ADD VALUE 'BONUS';

ALTER TYPE "SmsMessageKind" ADD VALUE 'BONUS_EARNED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'BONUS_REFERRAL';
ALTER TYPE "SmsMessageKind" ADD VALUE 'BONUS_EXPIRING';
ALTER TYPE "SmsMessageKind" ADD VALUE 'LEVEL_UP';
ALTER TYPE "SmsMessageKind" ADD VALUE 'LEVEL_EXPIRING';
