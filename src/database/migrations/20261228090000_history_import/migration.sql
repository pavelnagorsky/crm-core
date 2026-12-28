-- An event of a history import: handled on the clock of the event, never announced to anyone.
ALTER TABLE "DomainEvent" ADD COLUMN "history" BOOLEAN NOT NULL DEFAULT false;

-- A repeated request of a history import finds the document it made.
ALTER TABLE "InventoryDocument" ADD COLUMN "idempotencyKey" VARCHAR(36);
CREATE UNIQUE INDEX "InventoryDocument_locationId_idempotencyKey_key" ON "InventoryDocument"("locationId", "idempotencyKey");

CREATE TABLE "HistoryImport" (
    "brandId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "planVersion" VARCHAR(64) NOT NULL,
    "isPlanChanged" BOOLEAN NOT NULL DEFAULT false,
    "startedFrom" TIMESTAMP(3) NOT NULL,
    "filledTo" TIMESTAMP(3) NOT NULL,
    "openUntil" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoryImport_pkey" PRIMARY KEY ("brandId"),
    CONSTRAINT "HistoryImport_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "HistoryImport_runId_key" ON "HistoryImport"("runId");
