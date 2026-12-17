-- Audit of a location feature switched on or off (docs/location-features-api.md).

-- AlterEnum
ALTER TYPE "AuditEvent" ADD VALUE 'LOCATION_FEATURE_ENABLED';
ALTER TYPE "AuditEvent" ADD VALUE 'LOCATION_FEATURE_DISABLED';
