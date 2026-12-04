import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';

/**
 * Owns DomainEventInbox: which events a consumer already handled. Delivery is at least once; a
 * consumer that claims the event in the transaction of its effect gets that effect exactly once.
 */
@Injectable()
export class DomainEventInbox {
  /**
   * True the first time this consumer sees the event, false for a redelivery. A concurrent
   * delivery waits on the row until the first one commits or rolls back. `consumer` is the name of
   * the subscriber queue.
   */
  async claim(
    tx: Prisma.TransactionClient,
    message: Pick<DomainEventMessage, 'id'>,
    consumer: string,
  ): Promise<boolean> {
    const { count } = await tx.domainEventInbox.createMany({
      data: [{ eventId: message.id, consumer }],
      skipDuplicates: true,
    });
    return count === 1;
  }
}
