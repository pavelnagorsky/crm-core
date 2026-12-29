import { expect } from 'vitest';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DomainEventInput } from '../interfaces/domain-event-input.interface.js';
import { DomainEventType } from '../interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../services/domain-event-publisher.service.js';
import { RecordedDomainEvent } from './interfaces/recorded-domain-event.interface.js';

/**
 * Unit tests only: a `DomainEventPublisher` that writes nothing and remembers what was published.
 *
 *   const events = new RecordingPublisher();
 *   const service = new SuppliersService(db as never, events.publisher);
 *   await service.update(...);
 *   const event = events.expectPublished(SupplierUpdated, { supplierId: 'supplier' });
 *   expect(event.tx).toBe(db);                   // published in the transaction of the change
 *   expect(event.input.audit).toMatchObject(...);
 *
 * `expectPublished` fails with the list of what was published when nothing of the type matches.
 */
export class RecordingPublisher {
  readonly published: RecordedDomainEvent[] = [];

  /** Pass this where the code takes a `DomainEventPublisher`. */
  get publisher(): DomainEventPublisher {
    return this as unknown as DomainEventPublisher;
  }

  publish<TData>(
    type: DomainEventType<TData>,
    input: DomainEventInput<TData>,
  ): Promise<string> {
    const id = `event-${this.published.length + 1}`;
    this.published.push({
      id,
      tx: requireTransaction(),
      type: type.type,
      version: type.version,
      input: input as DomainEventInput<unknown>,
    });
    return Promise.resolve(id);
  }

  /** The first event of the type whose data contains `partialData` (each given field equal). */
  expectPublished<TData>(
    type: DomainEventType<TData>,
    partialData: Partial<TData> = {},
  ): RecordedDomainEvent<TData> {
    const ofType = this.published.filter((event) => event.type === type.type);
    const found = ofType.find((event) =>
      expect
        .objectContaining(partialData as object)
        .asymmetricMatch(event.input.data),
    );
    if (!found) {
      // Fails with a diff of what was published.
      expect(
        ofType.map((event) => event.input.data),
        `no ${type.type} with this data; published: ${this.published.map((event) => event.type).join(', ') || 'nothing'}`,
      ).toContainEqual(expect.objectContaining(partialData as object));
      throw new Error(`${type.type} was not published`);
    }
    return found as RecordedDomainEvent<TData>;
  }

  /** Nothing was published at all, or nothing of the type when one is given. */
  expectNotPublished(type?: DomainEventType<unknown>): void {
    expect(
      this.published
        .filter((event) => !type || event.type === type.type)
        .map((event) => event.type),
    ).toEqual([]);
  }
}
