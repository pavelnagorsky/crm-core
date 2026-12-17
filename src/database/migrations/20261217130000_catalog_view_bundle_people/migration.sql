-- A bundle for N people (docs/booking-party-api.md): a SUM price is the sum times N, the
-- catalog sorts and shows it as the bundle costs. A fixed price is already for everyone.
-- Services owns the unified catalog. Aggregate bundle metrics before ordering
-- or pagination, so a page is globally ordered across services and bundles.
CREATE OR REPLACE VIEW "ServiceCatalogView" AS
SELECT
  s."id", 'SERVICE'::text AS "kind", s."locationId", s."categoryId",
  c."name" AS "categoryName", s."title", s."description", s."status"::text AS "status",
  s."sortOrder", s."createdAt", s."price", s."durationMinutes"
FROM "Service" s
JOIN "Location" service_location ON service_location."id" = s."locationId"
JOIN "Brand" service_brand ON service_brand."id" = service_location."brandId"
LEFT JOIN "ServiceCategory" c ON c."id" = s."categoryId"
WHERE service_location."deletedAt" IS NULL AND service_brand."deletedAt" IS NULL
UNION ALL
SELECT
  b."id", 'BUNDLE'::text AS "kind", b."locationId", b."categoryId",
  c."name" AS "categoryName", b."title", b."description", b."status"::text AS "status",
  b."sortOrder", b."createdAt", COALESCE(b."fixedPrice", metrics."price" * COALESCE(b."people", 1), 0) AS "price",
  CASE WHEN b."executionMode" = 'PARALLEL'
    THEN COALESCE(metrics."parallelDuration", 0)
    ELSE COALESCE(metrics."sequentialDuration", 0)
  END AS "durationMinutes"
FROM "ServiceBundle" b
JOIN "Location" bundle_location ON bundle_location."id" = b."locationId"
JOIN "Brand" bundle_brand ON bundle_brand."id" = bundle_location."brandId"
LEFT JOIN "ServiceCategory" c ON c."id" = b."categoryId"
LEFT JOIN LATERAL (
  SELECT
    SUM(s."price") AS "price",
    SUM(s."durationMinutes" + s."bufferMinutes") AS "sequentialDuration",
    MAX(s."durationMinutes" + s."bufferMinutes") AS "parallelDuration"
  FROM "ServiceBundleItem" bi
  JOIN "Service" s ON s."id" = bi."serviceId"
  WHERE bi."bundleId" = b."id"
) metrics ON true
WHERE bundle_location."deletedAt" IS NULL AND bundle_brand."deletedAt" IS NULL;
