ALTER TABLE "Client"
ADD COLUMN "birthMonthDay" SMALLINT;

UPDATE "Client"
SET "birthMonthDay" =
  EXTRACT(MONTH FROM "birthDate")::SMALLINT * 100
  + EXTRACT(DAY FROM "birthDate")::SMALLINT
WHERE "birthDate" IS NOT NULL;

CREATE INDEX "Client_brandId_birthMonthDay_idx"
ON "Client"("brandId", "birthMonthDay");

CREATE TABLE "ClientActivity" (
  "clientId" TEXT NOT NULL,
  "brandId" TEXT NOT NULL,
  "visitsCount" INTEGER NOT NULL DEFAULT 0,
  "firstVisitAt" TIMESTAMP(3),
  "lastVisitAt" TIMESTAMP(3),
  "firstVisitDay" DATE,
  "lastVisitDay" DATE,
  "lastVisitLocationId" TEXT,
  "lastStaffId" TEXT,
  "lastStaffName" VARCHAR(250),
  "favouriteStaffId" TEXT,
  "avgIntervalDays" INTEGER,
  "sleepingFrom" DATE,
  "goneFrom" DATE,
  "nextBookingAt" TIMESTAMP(3),
  "nextBookingId" TEXT,
  "nextBookingLocationId" TEXT,
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ClientActivity_pkey" PRIMARY KEY ("clientId"),
  CONSTRAINT "ClientActivity_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "Client"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ClientActivity_brandId_lastVisitAt_idx"
ON "ClientActivity"("brandId", "lastVisitAt");
CREATE INDEX "ClientActivity_brandId_nextBookingAt_idx"
ON "ClientActivity"("brandId", "nextBookingAt");
CREATE INDEX "ClientActivity_brandId_visitsCount_idx"
ON "ClientActivity"("brandId", "visitsCount");
CREATE INDEX "ClientActivity_brandId_sleepingFrom_idx"
ON "ClientActivity"("brandId", "sleepingFrom");
CREATE INDEX "ClientActivity_brandId_firstVisitAt_idx"
ON "ClientActivity"("brandId", "firstVisitAt");
CREATE INDEX "ClientActivity_nextBookingAt_idx"
ON "ClientActivity"("nextBookingAt");

CREATE TABLE "ClientSpend" (
  "clientId" TEXT NOT NULL,
  "currency" VARCHAR(3) NOT NULL,
  "total" DECIMAL(12,2) NOT NULL,

  CONSTRAINT "ClientSpend_pkey" PRIMARY KEY ("clientId", "currency"),
  CONSTRAINT "ClientSpend_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "Client"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ClientSpend_currency_total_idx"
ON "ClientSpend"("currency", "total");
