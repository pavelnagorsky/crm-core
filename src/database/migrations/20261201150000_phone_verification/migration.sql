-- Phones confirmed by an SMS code and requests without the code (docs/phone-verification-api.md).
ALTER TABLE "Booking" ADD COLUMN "phoneUnverified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "requestIp" VARCHAR(64);

CREATE TYPE "PhoneVerificationStatus" AS ENUM ('ACTIVE', 'VERIFIED', 'UNAVAILABLE');
CREATE TYPE "PhoneCodeSmsStatus" AS ENUM ('RESERVED', 'SENT', 'UNKNOWN', 'FAILED');

CREATE TABLE "VerifiedPhone" (
    "phone" VARCHAR(30) NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "VerifiedPhone_pkey" PRIMARY KEY ("phone")
);

CREATE TABLE "PhoneVerification" (
    "id" TEXT NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "locationId" TEXT NOT NULL,
    "status" "PhoneVerificationStatus" NOT NULL DEFAULT 'ACTIVE',
    "codeHash" CHAR(64),
    "expiresAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "requestAllowedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PhoneVerification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PhoneCodeSms" (
    "id" TEXT NOT NULL,
    "verificationId" TEXT NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "locationId" TEXT NOT NULL,
    "ip" VARCHAR(64) NOT NULL,
    "status" "PhoneCodeSmsStatus" NOT NULL DEFAULT 'RESERVED',
    "providerId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PhoneCodeSms_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VerifiedPhone_lastUsedAt_idx" ON "VerifiedPhone"("lastUsedAt");
CREATE INDEX "PhoneVerification_createdAt_idx" ON "PhoneVerification"("createdAt");
CREATE INDEX "PhoneVerification_phone_idx" ON "PhoneVerification"("phone");
CREATE INDEX "PhoneCodeSms_phone_createdAt_idx" ON "PhoneCodeSms"("phone", "createdAt");
CREATE INDEX "PhoneCodeSms_ip_createdAt_idx" ON "PhoneCodeSms"("ip", "createdAt");
CREATE INDEX "PhoneCodeSms_locationId_createdAt_idx" ON "PhoneCodeSms"("locationId", "createdAt");
CREATE INDEX "PhoneCodeSms_createdAt_idx" ON "PhoneCodeSms"("createdAt");
CREATE INDEX "PhoneCodeSms_verificationId_idx" ON "PhoneCodeSms"("verificationId");
-- Partial, so not in schema.prisma: only the requests without a code are counted by these.
CREATE INDEX "Booking_unverified_phone_idx" ON "Booking"("clientPhone") WHERE "phoneUnverified";
CREATE INDEX "Booking_unverified_ip_idx" ON "Booking"("requestIp", "createdAt") WHERE "phoneUnverified";

ALTER TABLE "PhoneCodeSms" ADD CONSTRAINT "PhoneCodeSms_verificationId_fkey"
    FOREIGN KEY ("verificationId") REFERENCES "PhoneVerification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
