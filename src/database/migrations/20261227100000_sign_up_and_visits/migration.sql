CREATE TYPE "SignUpMethod" AS ENUM ('EMAIL', 'GOOGLE', 'YANDEX', 'VK');
CREATE TYPE "SignInMethod" AS ENUM ('PASSWORD', 'EMAIL_CONFIRMATION', 'GOOGLE', 'YANDEX', 'VK');

ALTER TABLE "User" ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "signUpCampaign" VARCHAR(255),
ADD COLUMN     "signUpMethod" "SignUpMethod",
ADD COLUMN     "signUpSource" "TrafficSource",
ADD COLUMN     "signUpSourceDetail" VARCHAR(255);

ALTER TABLE "TelegramLink" ADD COLUMN     "lastUsedAt" TIMESTAMP(3);

CREATE TABLE "UserSignIn" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "method" "SignInMethod" NOT NULL,
    "userAgent" VARCHAR(512),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSignIn_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UserSignIn_userId_createdAt_idx" ON "UserSignIn"("userId", "createdAt");
CREATE INDEX "UserSignIn_createdAt_idx" ON "UserSignIn"("createdAt");
CREATE INDEX "User_createdAt_id_idx" ON "User"("createdAt", "id");
CREATE INDEX "User_lastSeenAt_idx" ON "User"("lastSeenAt");

ALTER TABLE "UserSignIn" ADD CONSTRAINT "UserSignIn_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
