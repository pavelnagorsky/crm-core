-- Audit of location hours (docs/resources-rental-tech.md, 8.2). Its own file: a new enum value cannot be used in the
-- transaction that adds it.

-- AlterEnum
ALTER TYPE "AuditEvent" ADD VALUE 'LOCATION_HOURS_UPDATED';
