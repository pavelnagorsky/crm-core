import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';

/**
 * Owns DomainEventInbox: which events a consumer already handled. Delivery is at least once; a
 * consumer that claims the event in the transaction of its effect gets that effect exactly once.
 */
@Injectable()
export class DomainEventInbox {
  constructor(private readonly db: DatabaseService) {}

  /**
   * True the first time this consumer sees the event, false for a redelivery. A concurrent
   * delivery waits on the row until the first one commits or rolls back. `consumer` is the name of
   * the subscriber queue.
   */
  async claim(
    message: Pick<DomainEventMessage, 'id'>,
    consumer: string,
  ): Promise<boolean> {
    requireTransaction();
    const { count } = await this.db.domainEventInbox.createMany({
      data: [{ eventId: message.id, consumer }],
      skipDuplicates: true,
    });
    return count === 1;
  }
}
