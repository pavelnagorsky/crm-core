-- Domain events: the outbox of business facts, handed to subscriber queues (docs/staff-notifications-events-plan.md).
CREATE TABLE "DomainEvent" (
    "id" TEXT NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "version" INTEGER NOT NULL,
    "brandId" TEXT,
    "locationId" TEXT,
    "actorId" TEXT,
    "actorName" VARCHAR(300) NOT NULL,
    "actorRole" "AuditActorRole" NOT NULL,
    "subjectType" VARCHAR(50),
    "subjectId" TEXT,
    "data" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMP(3),

    CONSTRAINT "DomainEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DomainEvent_dispatchedAt_occurredAt_idx" ON "DomainEvent"("dispatchedAt", "occurredAt");

CREATE INDEX "DomainEvent_subjectType_subjectId_occurredAt_idx" ON "DomainEvent"("subjectType", "subjectId", "occurredAt");
