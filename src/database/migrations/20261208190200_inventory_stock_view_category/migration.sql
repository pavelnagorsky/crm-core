-- The category of the product, to filter the stock list. The new column goes last:
-- CREATE OR REPLACE VIEW only allows adding columns at the end.
CREATE OR REPLACE VIEW "InventoryStockView" AS
SELECT
  pl."locationId",
  pl."id" AS "productLocationId",
  pl."productId",
  p."name",
  p."sku",
  p."barcode",
  p."unit",
  COALESCE(b."quantityOnHand", 0) AS "quantityOnHand",
  COALESCE(b."averageUnitCost", 0) AS "averageUnitCost",
  COALESCE(b."stockValue", 0) AS "stockValue",
  pl."reorderLevel",
  COALESCE(b."quantityOnHand", 0) <= pl."reorderLevel" AS "lowStock",
  COALESCE(b."quantityOnHand", 0) <= 0 AS "outOfStock",
  b."updatedAt",
  p."isForSale",
  p."isForInternalUse",
  p."categoryId"
FROM "ProductLocation" pl
JOIN "Location" stock_location ON stock_location."id" = pl."locationId"
JOIN "Brand" stock_brand ON stock_brand."id" = stock_location."brandId"
JOIN "Product" p ON p."id" = pl."productId"
LEFT JOIN "InventoryBalance" b ON b."productLocationId" = pl."id"
WHERE pl."trackInventory" = true
  AND stock_location."deletedAt" IS NULL AND stock_brand."deletedAt" IS NULL;
