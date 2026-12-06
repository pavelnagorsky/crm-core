-- Product sales scans filter order lines by location, status and date without a join to the order.
ALTER TABLE "OrderItem" ADD COLUMN "locationId" TEXT;

UPDATE "OrderItem" i
SET "locationId" = o."locationId"
FROM "Order" o
WHERE o."id" = i."orderId";

ALTER TABLE "OrderItem" ALTER COLUMN "locationId" SET NOT NULL;

CREATE INDEX "OrderItem_locationId_status_occurredAt_idx" ON "OrderItem"("locationId", "status", "occurredAt");
