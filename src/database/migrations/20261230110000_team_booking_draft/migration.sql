-- «Записать» of the team bot: the booking being made, step by step.
ALTER TYPE "TelegramAwaitedText" ADD VALUE 'BOOKING';

CREATE TYPE "TeamBookingDraftStatus" AS ENUM ('OPEN', 'DONE', 'DROPPED');
CREATE TYPE "TeamBookingDraftStep" AS ENUM ('CLIENT', 'SERVICE', 'ADD_SERVICE', 'DURATION', 'STAFF', 'TIME', 'CHECK');

CREATE TABLE "TeamBookingDraft" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "status" "TeamBookingDraftStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "editing" "TeamBookingDraftStep",
    "serviceFirst" BOOLEAN NOT NULL DEFAULT false,
    "clientId" TEXT,
    "clientName" VARCHAR(100),
    "clientPhone" VARCHAR(20),
    "isNewClient" BOOLEAN NOT NULL DEFAULT false,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "serviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "durationMinutes" INTEGER,
    "staffId" TEXT,
    "day" VARCHAR(10),
    "time" VARCHAR(5),
    "shownDay" VARCHAR(10),
    "windowFrom" VARCHAR(5),
    "windowTo" VARCHAR(5),
    "staffIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "total" DECIMAL(10,2),
    "bookingId" TEXT,
    "idempotencyKey" VARCHAR(36) NOT NULL,
    "messageId" INTEGER,
    "touchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamBookingDraft_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TeamBookingDraft_linkId_status_touchedAt_idx" ON "TeamBookingDraft"("linkId", "status", "touchedAt");
CREATE INDEX "TeamBookingDraft_locationId_idx" ON "TeamBookingDraft"("locationId");
CREATE INDEX "TeamBookingDraft_touchedAt_idx" ON "TeamBookingDraft"("touchedAt");

ALTER TABLE "TeamBookingDraft" ADD CONSTRAINT "TeamBookingDraft_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "TelegramLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamBookingDraft" ADD CONSTRAINT "TeamBookingDraft_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;
