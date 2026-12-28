import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { deadLetterQueueOf } from './constants/domain-events.constants.js';
import { DomainEventBacklog } from './interfaces/domain-event-backlog.interface.js';
import { DomainEventMessage } from './interfaces/domain-event-message.interface.js';
import { DomainEventSubscribers } from './services/domain-event-subscribers.service.js';

/**
 * What other modules may read about the delivery of events to a subscriber queue, for one location
 * (its brand-level events, which carry no location, included). Read-only: the queues and the jobs
 * of pg-boss stay inside this module.
 */
@Injectable()
export class DomainEventsFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly subscribers: DomainEventSubscribers,
  ) {}

  /**
   * True while something of the location is on the way to `queue`: an event waits for the relay,
   * or a job of the queue waits, runs or waits for a retry. A job given up (in `<queue>.dead-letter`)
   * is not pending: see `failed`.
   */
  async pending(queue: string, locationId: string): Promise<boolean> {
    const brandId = await this.brandOf(locationId);
    const event = await this.db.domainEvent.findFirst({
      where: {
        dispatchedAt: null,
        OR: [
          { locationId },
          ...(brandId ? [{ locationId: null, brandId }] : []),
        ],
      },
      select: { id: true },
    });
    if (event) return true;
    const jobs = await this.db.$queryRaw<{ pending: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pgboss.job
        WHERE name = ${queue}
          AND state::text IN ('created', 'retry', 'active')
          AND (
            data->>'locationId' = ${locationId}
            OR (data->>'locationId' IS NULL AND data->>'brandId' = ${brandId})
          )
      ) AS pending`;
    return jobs[0]?.pending ?? false;
  }

  /**
   * How far the subscribers are behind the brand: events and jobs still on the way (a job delayed to a later moment is
   * not), and jobs given up. A queue whose subscriber was removed from the code still gets events, but nobody works it: it
   * does not count.
   */
  async brandBacklog(brandId: string): Promise<DomainEventBacklog> {
    const queues = this.subscribers.queues();
    const deadLetters = queues.map(deadLetterQueueOf);
    const [row] = await this.db.$queryRaw<DomainEventBacklog[]>`
      WITH places AS (SELECT "id" FROM "Location" WHERE "brandId" = ${brandId}),
      jobs AS (
        SELECT name = ANY(${deadLetters}) AS dead FROM pgboss.job
        WHERE name = ANY(${[...queues, ...deadLetters]})
          AND state::text IN ('created', 'retry', 'active')
          AND (start_after <= now() OR state::text = 'retry')
          AND (data->>'brandId' = ${brandId} OR data->>'locationId' IN (SELECT "id" FROM places))
          AND data ? 'occurredAt'
      )
      SELECT
        ((SELECT count(*) FROM "DomainEvent"
          WHERE "dispatchedAt" IS NULL
            AND ("brandId" = ${brandId} OR "locationId" IN (SELECT "id" FROM places)))
         + (SELECT count(*) FROM jobs WHERE NOT dead))::int AS "pending",
        (SELECT count(*) FROM jobs WHERE dead)::int AS "failed"`;
    return row;
  }

  /**
   * Events of the location that `queue` gave up: they wait in `<queue>.dead-letter` for the next
   * replay (hourly and on start, `DomainEventDeadLetters`). One message per event, oldest first.
   */
  async failed(
    queue: string,
    locationId: string,
  ): Promise<DomainEventMessage[]> {
    const brandId = await this.brandOf(locationId);
    const rows = await this.db.$queryRaw<{ data: DomainEventMessage }[]>`
      SELECT data FROM pgboss.job
      WHERE name = ${deadLetterQueueOf(queue)}
        AND state::text IN ('created', 'retry')
        AND (
          data->>'locationId' = ${locationId}
          OR (data->>'locationId' IS NULL AND data->>'brandId' = ${brandId})
        )
      ORDER BY created_on, id`;
    const seen = new Set<string>();
    return rows
      .map((row) => row.data)
      .filter((message) => {
        if (seen.has(message.id)) return false;
        seen.add(message.id);
        return true;
      });
  }

  private async brandOf(locationId: string): Promise<string | null> {
    const location = await this.db.location.findUnique({
      where: { id: locationId },
      select: { brandId: true },
    });
    return location?.brandId ?? null;
  }
}
