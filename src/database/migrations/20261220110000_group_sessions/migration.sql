-- Group sessions and their series (docs/companies-groups-tech.md, 2.1 and 2.3).
-- CreateEnum
CREATE TYPE "GroupSessionStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GroupSeriesStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "GroupSeriesMemberStatus" AS ENUM ('ACTIVE', 'LEFT');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "groupSessionId" TEXT,
ADD COLUMN     "groupSessionVersion" INTEGER;

-- CreateTable
CREATE TABLE "GroupSession" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "seriesId" TEXT,
    "seriesDate" DATE,
    "openedAt" TIMESTAMP(3),
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "seats" SMALLINT NOT NULL,
    "status" "GroupSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" VARCHAR(1000),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupSeries" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "weekdays" SMALLINT[],
    "startMinute" SMALLINT NOT NULL,
    "durationMinutes" SMALLINT NOT NULL,
    "seats" SMALLINT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "generatedUntil" DATE NOT NULL,
    "status" "GroupSeriesStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupSeriesMember" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "partySize" SMALLINT NOT NULL,
    "fromDate" DATE NOT NULL,
    "status" "GroupSeriesMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "leftAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupSeriesMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GroupSession_locationId_startAt_idx" ON "GroupSession"("locationId", "startAt");

-- CreateIndex
CREATE INDEX "GroupSession_staffId_endAt_idx" ON "GroupSession"("staffId", "endAt");

-- CreateIndex
CREATE INDEX "GroupSession_seriesId_startAt_idx" ON "GroupSession"("seriesId", "startAt");

-- CreateIndex
CREATE INDEX "GroupSession_serviceId_startAt_idx" ON "GroupSession"("serviceId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "GroupSession_seriesId_seriesDate_key" ON "GroupSession"("seriesId", "seriesDate");

-- CreateIndex
CREATE INDEX "GroupSeries_locationId_status_idx" ON "GroupSeries"("locationId", "status");

-- CreateIndex
CREATE INDEX "GroupSeriesMember_clientId_idx" ON "GroupSeriesMember"("clientId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_groupSessionId_fkey" FOREIGN KEY ("groupSessionId") REFERENCES "GroupSession"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "GroupSeries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSeries" ADD CONSTRAINT "GroupSeries_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSeries" ADD CONSTRAINT "GroupSeries_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSeries" ADD CONSTRAINT "GroupSeries_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSeriesMember" ADD CONSTRAINT "GroupSeriesMember_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "GroupSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSeriesMember" ADD CONSTRAINT "GroupSeriesMember_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules of the tables.
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_time_check" CHECK ("endAt" > "startAt");
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_seats_check" CHECK ("seats" BETWEEN 1 AND 200);
ALTER TABLE "GroupSeries" ADD CONSTRAINT "GroupSeries_rule_check" CHECK (
  "weekdays" IS NOT NULL
  AND cardinality("weekdays") BETWEEN 1 AND 7
  AND "weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::SMALLINT[]
  AND "startMinute" BETWEEN 0 AND 1439
  AND "durationMinutes" BETWEEN 1 AND 1440
  AND "seats" BETWEEN 1 AND 200
  AND ("endsOn" IS NULL OR "endsOn" >= "startsOn")
);
ALTER TABLE "GroupSeriesMember" ADD CONSTRAINT "GroupSeriesMember_partySize_check" CHECK ("partySize" BETWEEN 1 AND 20);

-- Seats of a session are counted over its bookings; a client has one active booking in it.
CREATE INDEX "Booking_group_session_idx" ON "Booking" ("groupSessionId")
  WHERE "groupSessionId" IS NOT NULL AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Booking_group_client_uq" ON "Booking" ("groupSessionId", "clientId")
  WHERE "groupSessionId" IS NOT NULL AND "clientId" IS NOT NULL AND "deletedAt" IS NULL
    AND "status" IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW');

CREATE INDEX "GroupSession_public_idx" ON "GroupSession" ("locationId", "startAt") WHERE "status" = 'SCHEDULED';
CREATE INDEX "GroupSeries_generate_idx" ON "GroupSeries" ("generatedUntil") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "GroupSeriesMember_active_uq" ON "GroupSeriesMember" ("seriesId", "clientId") WHERE "status" = 'ACTIVE';
