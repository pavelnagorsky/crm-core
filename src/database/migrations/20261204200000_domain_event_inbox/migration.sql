-- The handled-events mark of a consumer, shared by all domain event subscribers (was ClientNotificationEvent).
CREATE TABLE "DomainEventInbox" (
    "eventId" TEXT NOT NULL,
    "consumer" VARCHAR(100) NOT NULL,
    "handledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DomainEventInbox_pkey" PRIMARY KEY ("eventId","consumer")
);

CREATE INDEX "DomainEventInbox_handledAt_idx" ON "DomainEventInbox"("handledAt");

INSERT INTO "DomainEventInbox" ("eventId", "consumer", "handledAt")
SELECT "eventId", 'client-notifications.events', "handledAt" FROM "ClientNotificationEvent";

DROP TABLE "ClientNotificationEvent";
