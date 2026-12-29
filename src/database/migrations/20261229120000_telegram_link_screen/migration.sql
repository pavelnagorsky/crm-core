-- The team bot keeps nothing itself: the branch, the recent businesses and the last opened screen of the person
-- (crm-frontend docs/team-bot-stage-1-tech-plan.md, section 3). Only new columns with defaults.
CREATE TYPE "TelegramAwaitedText" AS ENUM ('CLIENT', 'BRAND');

ALTER TABLE "TelegramLink"
  ADD COLUMN "currentLocationId" TEXT,
  ADD COLUMN "recentBrandIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "screenOpenedAt" TIMESTAMP(3),
  ADD COLUMN "awaitedText" "TelegramAwaitedText",
  ADD COLUMN "askedText" VARCHAR(500),
  ADD COLUMN "menuVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "TelegramLink" ADD CONSTRAINT "TelegramLink_currentLocationId_fkey"
  FOREIGN KEY ("currentLocationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
