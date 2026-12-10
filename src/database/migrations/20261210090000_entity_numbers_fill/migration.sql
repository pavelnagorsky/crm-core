-- Rows written without a number by code older than 20261208140000_entity_numbers (it reached
-- stage before that code, 2026-12-10) get the next numbers of their brand, then the number is
-- required again. Changes nothing where every row is numbered.

WITH missing AS (
    SELECT b."id", l."brandId",
           ROW_NUMBER() OVER (
               PARTITION BY l."brandId"
               ORDER BY b."createdAt", b."id"
           )::INTEGER AS position
    FROM "Booking" b
    JOIN "Location" l ON l."id" = b."locationId"
    WHERE b."number" IS NULL
),
numbered AS (
    SELECT m."id", m."brandId",
           COALESCE(c."value", 0) + m.position AS number
    FROM missing m
    LEFT JOIN "BrandCounter" c
      ON c."brandId" = m."brandId" AND c."kind" = 'BOOKING'::"BrandCounterKind"
)
UPDATE "Booking" b
SET "number" = numbered.number
FROM numbered
WHERE numbered."id" = b."id";

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT l."brandId", 'BOOKING'::"BrandCounterKind", MAX(b."number")
FROM "Booking" b
JOIN "Location" l ON l."id" = b."locationId"
GROUP BY l."brandId"
ON CONFLICT ("brandId", "kind") DO UPDATE
SET "value" = GREATEST("BrandCounter"."value", EXCLUDED."value");

ALTER TABLE "Booking" ALTER COLUMN "number" SET NOT NULL;

WITH missing AS (
    SELECT o."id", l."brandId",
           ROW_NUMBER() OVER (
               PARTITION BY l."brandId"
               ORDER BY o."createdAt", o."id"
           )::INTEGER AS position
    FROM "Order" o
    JOIN "Location" l ON l."id" = o."locationId"
    WHERE o."number" IS NULL
),
numbered AS (
    SELECT m."id", m."brandId",
           COALESCE(c."value", 0) + m.position AS number
    FROM missing m
    LEFT JOIN "BrandCounter" c
      ON c."brandId" = m."brandId" AND c."kind" = 'ORDER'::"BrandCounterKind"
)
UPDATE "Order" o
SET "number" = numbered.number
FROM numbered
WHERE numbered."id" = o."id";

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT l."brandId", 'ORDER'::"BrandCounterKind", MAX(o."number")
FROM "Order" o
JOIN "Location" l ON l."id" = o."locationId"
GROUP BY l."brandId"
ON CONFLICT ("brandId", "kind") DO UPDATE
SET "value" = GREATEST("BrandCounter"."value", EXCLUDED."value");

ALTER TABLE "Order" ALTER COLUMN "number" SET NOT NULL;

WITH missing AS (
    SELECT d."id", l."brandId",
           ROW_NUMBER() OVER (
               PARTITION BY l."brandId"
               ORDER BY d."createdAt", d."id"
           )::INTEGER AS position
    FROM "InventoryDocument" d
    JOIN "Location" l ON l."id" = d."locationId"
    WHERE d."number" IS NULL
),
numbered AS (
    SELECT m."id", m."brandId",
           COALESCE(c."value", 0) + m.position AS number
    FROM missing m
    LEFT JOIN "BrandCounter" c
      ON c."brandId" = m."brandId" AND c."kind" = 'INVENTORY_DOCUMENT'::"BrandCounterKind"
)
UPDATE "InventoryDocument" d
SET "number" = numbered.number
FROM numbered
WHERE numbered."id" = d."id";

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT l."brandId", 'INVENTORY_DOCUMENT'::"BrandCounterKind", MAX(d."number")
FROM "InventoryDocument" d
JOIN "Location" l ON l."id" = d."locationId"
GROUP BY l."brandId"
ON CONFLICT ("brandId", "kind") DO UPDATE
SET "value" = GREATEST("BrandCounter"."value", EXCLUDED."value");

ALTER TABLE "InventoryDocument" ALTER COLUMN "number" SET NOT NULL;
