ALTER TABLE "Booking" ADD COLUMN "number" INTEGER;
ALTER TABLE "Order" ADD COLUMN "number" INTEGER;
ALTER TABLE "InventoryDocument" ADD COLUMN "number" INTEGER;

WITH numbered AS (
    SELECT b."id",
           ROW_NUMBER() OVER (
               PARTITION BY l."brandId"
               ORDER BY b."createdAt", b."id"
           )::INTEGER AS number
    FROM "Booking" b
    JOIN "Location" l ON l."id" = b."locationId"
)
UPDATE "Booking" b
SET "number" = numbered.number
FROM numbered
WHERE numbered."id" = b."id";

WITH numbered AS (
    SELECT o."id",
           ROW_NUMBER() OVER (
               PARTITION BY l."brandId"
               ORDER BY o."createdAt", o."id"
           )::INTEGER AS number
    FROM "Order" o
    JOIN "Location" l ON l."id" = o."locationId"
)
UPDATE "Order" o
SET "number" = numbered.number
FROM numbered
WHERE numbered."id" = o."id";

WITH numbered AS (
    SELECT d."id",
           ROW_NUMBER() OVER (
               PARTITION BY l."brandId"
               ORDER BY d."createdAt", d."id"
           )::INTEGER AS number
    FROM "InventoryDocument" d
    JOIN "Location" l ON l."id" = d."locationId"
)
UPDATE "InventoryDocument" d
SET "number" = numbered.number
FROM numbered
WHERE numbered."id" = d."id";

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT l."brandId", 'BOOKING'::"BrandCounterKind", MAX(b."number")
FROM "Booking" b
JOIN "Location" l ON l."id" = b."locationId"
GROUP BY l."brandId"
ON CONFLICT ("brandId", "kind") DO UPDATE
SET "value" = GREATEST("BrandCounter"."value", EXCLUDED."value");

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT l."brandId", 'ORDER'::"BrandCounterKind", MAX(o."number")
FROM "Order" o
JOIN "Location" l ON l."id" = o."locationId"
GROUP BY l."brandId"
ON CONFLICT ("brandId", "kind") DO UPDATE
SET "value" = GREATEST("BrandCounter"."value", EXCLUDED."value");

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT l."brandId", 'INVENTORY_DOCUMENT'::"BrandCounterKind", MAX(d."number")
FROM "InventoryDocument" d
JOIN "Location" l ON l."id" = d."locationId"
GROUP BY l."brandId"
ON CONFLICT ("brandId", "kind") DO UPDATE
SET "value" = GREATEST("BrandCounter"."value", EXCLUDED."value");

ALTER TABLE "Booking" ALTER COLUMN "number" SET NOT NULL;
ALTER TABLE "Order" ALTER COLUMN "number" SET NOT NULL;
ALTER TABLE "InventoryDocument" ALTER COLUMN "number" SET NOT NULL;

CREATE UNIQUE INDEX "Booking_locationId_number_key" ON "Booking"("locationId", "number");
CREATE UNIQUE INDEX "Order_locationId_number_key" ON "Order"("locationId", "number");
CREATE UNIQUE INDEX "InventoryDocument_locationId_number_key" ON "InventoryDocument"("locationId", "number");
