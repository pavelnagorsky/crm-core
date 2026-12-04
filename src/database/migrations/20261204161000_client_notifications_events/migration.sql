-- Client notifications react to domain events: the events already handled, so a redelivery sends nothing twice.
CREATE TABLE "ClientNotificationEvent" (
    "eventId" TEXT NOT NULL,
    "handledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientNotificationEvent_pkey" PRIMARY KEY ("eventId")
);

CREATE INDEX "ClientNotificationEvent_handledAt_idx" ON "ClientNotificationEvent"("handledAt");
