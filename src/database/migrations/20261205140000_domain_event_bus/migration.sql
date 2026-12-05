-- The domain event bus (docs/refactoring-plan.md, D7, M0 for DomainEvent and M1).

-- When a delayed event may reach its subscribers; the relay hands it over at once as a pg-boss job with startAfter.
ALTER TABLE "DomainEvent" ADD COLUMN "deliverAt" TIMESTAMPTZ(3);

-- Partial, so not in schema.prisma: the relay reads only the events not handed over yet.
DROP INDEX "DomainEvent_dispatchedAt_occurredAt_idx";
CREATE INDEX "DomainEvent_undispatched_idx" ON "DomainEvent"("occurredAt", "id") WHERE "dispatchedAt" IS NULL;

-- Wakes the relay (LISTEN domain_event) once per inserting statement. NOTIFY is sent at commit and
-- folded within a transaction, so a rolled back insert wakes nobody.
CREATE FUNCTION domain_event_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('domain_event', '');
  RETURN NULL;
END;
$$;

CREATE TRIGGER domain_event_notify
  AFTER INSERT ON "DomainEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION domain_event_notify();
