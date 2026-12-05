-- Partial indexes for calendar overlap checks and the booking crons (docs/refactoring-plan.md, M0).
CREATE INDEX "CalendarEvent_location_end_none_idx" ON "CalendarEvent"("locationId", "endDateTime") WHERE "repeatType" = 'NONE';
CREATE INDEX "CalendarEvent_location_staff_end_none_idx" ON "CalendarEvent"("locationId", "staffId", "endDateTime") WHERE "repeatType" = 'NONE';

DROP INDEX "Booking_status_idx";
CREATE INDEX "Booking_confirmed_endAt_idx" ON "Booking"("endAt") WHERE "status" = 'CONFIRMED' AND "deletedAt" IS NULL;
CREATE INDEX "Booking_review_request_endAt_idx" ON "Booking"("endAt") WHERE "status" = 'COMPLETED' AND "reviewRequestSentAt" IS NULL AND "deletedAt" IS NULL;

CREATE INDEX "LoyaltyEntry_bookingId_idx" ON "LoyaltyEntry"("bookingId");
CREATE INDEX "LoyaltyAccount_type_status_validUntil_idx" ON "LoyaltyAccount"("type", "status", "validUntil");

-- Prefixes of the 4-column indexes with createdAt.
DROP INDEX "AuditLog_brandId_entityType_entityId_idx";
DROP INDEX "AuditLog_locationId_entityType_entityId_idx";
