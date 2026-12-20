-- Audit of group sessions (docs/companies-groups-tech.md, 12). Its own file: a new enum value cannot be used in the
-- transaction that adds it.

-- AlterEnum
ALTER TYPE "AuditEntity" ADD VALUE 'GROUP_SESSION';

-- AlterEnum
ALTER TYPE "AuditEvent" ADD VALUE 'GROUP_SESSION_CREATED';
ALTER TYPE "AuditEvent" ADD VALUE 'GROUP_SESSION_UPDATED';
ALTER TYPE "AuditEvent" ADD VALUE 'GROUP_SESSION_CANCELLED';
