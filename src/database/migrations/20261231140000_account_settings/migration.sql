-- «Настройки профиля»: codes for a new email next to the codes for a new password, and the sign-out on other devices.
-- "PasswordResetCode" stays for the previous code that still runs during the deploy; the next release drops it.
CREATE TYPE "AccountCodePurpose" AS ENUM ('PASSWORD', 'EMAIL');

CREATE TABLE "AccountCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "AccountCodePurpose" NOT NULL,
    "codeHash" VARCHAR(255) NOT NULL,
    "email" VARCHAR(254),
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AccountCode_userId_purpose_key" ON "AccountCode"("userId", "purpose");

ALTER TABLE "AccountCode" ADD CONSTRAINT "AccountCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "User" ADD COLUMN "signedOutAt" TIMESTAMP(3);
