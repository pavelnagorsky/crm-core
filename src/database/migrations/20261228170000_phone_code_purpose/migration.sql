-- What a code was asked for: a booking or «Мои записи» (docs/guest-page-api.md). Each has its own daily limit of a location.
CREATE TYPE "PhoneCodePurpose" AS ENUM ('BOOKING', 'GUEST_PAGE');

ALTER TABLE "PhoneCodeSms" ADD COLUMN "purpose" "PhoneCodePurpose" NOT NULL DEFAULT 'BOOKING';
