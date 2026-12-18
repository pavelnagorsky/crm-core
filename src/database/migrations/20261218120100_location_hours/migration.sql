-- Location hours and shifts in minutes (docs/resources-rental-tech.md, 4). One release: there is no production yet.

-- StaffShift: minutes from local midnight instead of TIME; 24:00 (1440) is the end of the day. The old end 00:00 and
-- the 23:59 workaround both meant «until the end of the day».
ALTER TABLE "StaffShift" ADD COLUMN "startMinute" SMALLINT, ADD COLUMN "endMinute" SMALLINT;
UPDATE "StaffShift" SET
  "startMinute" = EXTRACT(HOUR FROM "startTime") * 60 + EXTRACT(MINUTE FROM "startTime"),
  "endMinute" = CASE
    WHEN "endTime" IN (TIME '00:00', TIME '23:59') THEN 1440
    ELSE EXTRACT(HOUR FROM "endTime") * 60 + EXTRACT(MINUTE FROM "endTime")
  END;
ALTER TABLE "StaffShift"
  ALTER COLUMN "startMinute" SET NOT NULL,
  ALTER COLUMN "endMinute" SET NOT NULL,
  DROP COLUMN "startTime",
  DROP COLUMN "endTime",
  ADD CONSTRAINT "StaffShift_minutes_check" CHECK (
    "startMinute" >= 0 AND "startMinute" < "endMinute" AND "endMinute" <= 1440
  );

-- CreateTable
CREATE TABLE "LocationHoursDay" (
    "locationId" TEXT NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "openMinute" SMALLINT NOT NULL,
    "closeMinute" SMALLINT NOT NULL,

    CONSTRAINT "LocationHoursDay_pkey" PRIMARY KEY ("locationId","weekday"),
    -- 1440 is lifted by the night hours stage.
    CONSTRAINT "LocationHoursDay_check" CHECK (
      "weekday" BETWEEN 1 AND 7 AND "openMinute" >= 0 AND "openMinute" < "closeMinute" AND "closeMinute" <= 1440
    )
);

-- CreateTable
CREATE TABLE "LocationHoursOverride" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "dateFrom" DATE NOT NULL,
    "dateTo" DATE,
    "label" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationHoursOverride_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LocationHoursOverride_dates_check" CHECK ("dateTo" IS NULL OR "dateFrom" <= "dateTo")
);

-- CreateTable
CREATE TABLE "LocationHoursOverrideDay" (
    "overrideId" TEXT NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "openMinute" SMALLINT NOT NULL,
    "closeMinute" SMALLINT NOT NULL,

    CONSTRAINT "LocationHoursOverrideDay_pkey" PRIMARY KEY ("overrideId","weekday"),
    CONSTRAINT "LocationHoursOverrideDay_check" CHECK (
      "weekday" BETWEEN 1 AND 7 AND "openMinute" >= 0 AND "openMinute" < "closeMinute" AND "closeMinute" <= 1440
    )
);

-- CreateIndex
CREATE INDEX "LocationHoursOverride_locationId_dateFrom_idx" ON "LocationHoursOverride"("locationId", "dateFrom");

-- AddForeignKey
ALTER TABLE "LocationHoursDay" ADD CONSTRAINT "LocationHoursDay_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHoursOverride" ADD CONSTRAINT "LocationHoursOverride_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHoursOverrideDay" ADD CONSTRAINT "LocationHoursOverrideDay_overrideId_fkey" FOREIGN KEY ("overrideId") REFERENCES "LocationHoursOverride"("id") ON DELETE CASCADE ON UPDATE CASCADE;
