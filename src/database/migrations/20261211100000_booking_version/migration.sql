-- Version of a booking and of the subject of a domain event (docs/client-notice-state-plan.md, part 1).
ALTER TABLE "Booking" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DomainEvent" ADD COLUMN "subjectVersion" INTEGER;
