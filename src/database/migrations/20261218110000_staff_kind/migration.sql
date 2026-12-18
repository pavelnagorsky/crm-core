-- Resources as staff of kind RESOURCE (docs/resources-rental-tech.md, 2-3). Every row so far is a person. One
-- release: there is no production yet, so the columns get no lasting default and the old app is not kept alive.

-- CreateEnum
CREATE TYPE "StaffKind" AS ENUM ('PERSON', 'RESOURCE');

-- Staff
ALTER TABLE "Staff" ADD COLUMN "kind" "StaffKind" NOT NULL DEFAULT 'PERSON';
ALTER TABLE "Staff" ALTER COLUMN "kind" DROP DEFAULT;
CREATE UNIQUE INDEX "Staff_id_kind_key" ON "Staff"("id", "kind");
CREATE INDEX "Staff_locationId_kind_status_idx" ON "Staff"("locationId", "kind", "status");
-- A resource has no login, contacts or payroll fields.
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_resource_fields_check" CHECK (
  "kind" = 'PERSON' OR (
    "userId" IS NULL AND "phone" IS NULL AND "email" IS NULL AND "roleTitle" IS NULL AND
    "employmentType" IS NULL AND "taxId" IS NULL AND "employeeNumber" IS NULL AND
    "payoutMethod" IS NULL AND "payoutNote" IS NULL
  )
);

-- Service
ALTER TABLE "Service" ADD COLUMN "performerKind" "StaffKind" NOT NULL DEFAULT 'PERSON';
ALTER TABLE "Service" ALTER COLUMN "performerKind" DROP DEFAULT;
CREATE UNIQUE INDEX "Service_id_performerKind_key" ON "Service"("id", "performerKind");

-- StaffService: the kind of both sides, held by two composite foreign keys.
ALTER TABLE "StaffService" ADD COLUMN "kind" "StaffKind" NOT NULL DEFAULT 'PERSON';
ALTER TABLE "StaffService" ALTER COLUMN "kind" DROP DEFAULT;
ALTER TABLE "StaffService" DROP CONSTRAINT "StaffService_staffId_fkey";
ALTER TABLE "StaffService" DROP CONSTRAINT "StaffService_serviceId_fkey";
ALTER TABLE "StaffService" ADD CONSTRAINT "StaffService_staffId_kind_fkey"
  FOREIGN KEY ("staffId", "kind") REFERENCES "Staff"("id", "kind") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "StaffService" ADD CONSTRAINT "StaffService_serviceId_kind_fkey"
  FOREIGN KEY ("serviceId", "kind") REFERENCES "Service"("id", "performerKind") ON DELETE CASCADE ON UPDATE RESTRICT;

-- BookingItem: the kind of the staff of the line, for reports that never join Staff.
ALTER TABLE "BookingItem" ADD COLUMN "staffKind" "StaffKind" NOT NULL DEFAULT 'PERSON';
ALTER TABLE "BookingItem" ALTER COLUMN "staffKind" DROP DEFAULT;
CREATE INDEX "BookingItem_locationId_staffKind_startAt_idx" ON "BookingItem"("locationId", "staffKind", "startAt");

-- The kind of a staff member and of a service never changes.
CREATE FUNCTION "staff_kind_locked"() RETURNS trigger AS $$
BEGIN
  IF NEW."kind" IS DISTINCT FROM OLD."kind" THEN
    RAISE EXCEPTION 'Staff.kind never changes' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Staff_kind_locked" BEFORE UPDATE OF "kind" ON "Staff"
  FOR EACH ROW EXECUTE FUNCTION "staff_kind_locked"();

CREATE FUNCTION "service_performer_kind_locked"() RETURNS trigger AS $$
BEGIN
  IF NEW."performerKind" IS DISTINCT FROM OLD."performerKind" THEN
    RAISE EXCEPTION 'Service.performerKind never changes' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Service_performerKind_locked" BEFORE UPDATE OF "performerKind" ON "Service"
  FOR EACH ROW EXECUTE FUNCTION "service_performer_kind_locked"();
