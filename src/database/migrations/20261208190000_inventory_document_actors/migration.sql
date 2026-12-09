ALTER TABLE "InventoryDocument" ADD COLUMN "postedById" TEXT;
ALTER TABLE "InventoryDocument" ADD COLUMN "postedByName" VARCHAR(300);
ALTER TABLE "InventoryDocument" ADD COLUMN "voidedById" TEXT;
ALTER TABLE "InventoryDocument" ADD COLUMN "voidedByName" VARCHAR(300);

-- The last journal entry of the event for the document. A transfer writes a second entry
-- for the destination location, so the match is by the document id and its source location.
UPDATE "InventoryDocument" d
SET "postedById" = a."actorId",
    "postedByName" = a."actorName"
FROM (
    SELECT DISTINCT ON (l."entityId", l."locationId")
           l."entityId", l."locationId", l."actorId", l."actorName"
    FROM "AuditLog" l
    WHERE l."entityType" = 'INVENTORY' AND l."eventType" = 'INVENTORY_DOCUMENT_POSTED'
    ORDER BY l."entityId", l."locationId", l."occurredAt" DESC, l."createdAt" DESC
) a
WHERE a."entityId" = d."id" AND a."locationId" = d."locationId"
  AND d."status" IN ('POSTED', 'VOIDED');

UPDATE "InventoryDocument" d
SET "voidedById" = a."actorId",
    "voidedByName" = a."actorName"
FROM (
    SELECT DISTINCT ON (l."entityId", l."locationId")
           l."entityId", l."locationId", l."actorId", l."actorName"
    FROM "AuditLog" l
    WHERE l."entityType" = 'INVENTORY' AND l."eventType" = 'INVENTORY_DOCUMENT_VOIDED'
    ORDER BY l."entityId", l."locationId", l."occurredAt" DESC, l."createdAt" DESC
) a
WHERE a."entityId" = d."id" AND a."locationId" = d."locationId"
  AND d."status" = 'VOIDED';
