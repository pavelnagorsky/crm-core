import { Prisma } from '@prisma/client';
import { deadLetterQueueOf } from '../constants/domain-events.constants.js';
import {
  domainEventRoutesOf,
  routeDomainEvent,
} from '../domain-event-routes.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';
import { DomainEventRoutes } from '../interfaces/domain-event-routes.interface.js';
import { toMessage } from '../services/domain-event-relay.service.js';
import { DeadLetteredDomainEvent } from './interfaces/dead-lettered-domain-event.interface.js';

/**
 * E2E tests only: the relay and pg-boss replaced by a synchronous loop in the test process.
 *
 *   const bus = new DomainEventTestBus(tx, [app.get(StaffNotificationsSubscriber)]);
 *   await service.cancel(...);          // publishes booking.cancelled
 *   await bus.drain();                  // the subscriber has run, and whatever it published too
 *
 * `drain` takes every event the client sees that is not handed over yet, marks it handed over and
 * calls the `@OnDomainEvent` methods of the given subscribers in order, then repeats until nothing
 * is left. Delayed events (`deliverAt`) are delivered at once. Use it on a database without a
 * running relay, or inside the rolled-back transaction of the test. A failing handler fails `drain`.
 * An event of another version than a subscriber handles is not handed to it but kept in `deadLetters`.
 */
export class DomainEventTestBus {
  private readonly routes: DomainEventRoutes[];
  /** Events refused for their version, with the dead-letter queue the real routing sends them to. */
  readonly deadLetters: DeadLetteredDomainEvent[] = [];

  constructor(
    private readonly db: Pick<Prisma.TransactionClient, 'domainEvent'>,
    subscribers: object[],
  ) {
    this.routes = subscribers.map((subscriber) => {
      const routes = domainEventRoutesOf(subscriber);
      if (!routes)
        throw new Error(
          `${subscriber.constructor.name} has no @DomainEventSubscriber handlers`,
        );
      return routes;
    });
  }

  /** Delivers until no event waits; returns what it delivered, in order. */
  async drain(maxRounds = 20): Promise<DomainEventMessage[]> {
    const delivered: DomainEventMessage[] = [];
    for (let round = 0; round < maxRounds; round++) {
      const rows = await this.db.domainEvent.findMany({
        where: { dispatchedAt: null },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
      if (!rows.length) return delivered;
      await this.db.domainEvent.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { dispatchedAt: new Date() },
      });
      for (const row of rows) {
        const message = toMessage(row);
        for (const routes of this.routes) {
          const result = await routeDomainEvent(routes, message);
          if (result.outcome === 'version-mismatch')
            this.deadLetters.push({
              queue: deadLetterQueueOf(routes.queue),
              message,
              expectedVersion: result.expected,
            });
        }
        delivered.push(message);
      }
    }
    throw new Error(
      `Domain events still waiting after ${maxRounds} rounds: subscribers keep publishing`,
    );
  }
}
