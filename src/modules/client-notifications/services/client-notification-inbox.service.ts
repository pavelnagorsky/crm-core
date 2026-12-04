import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { HANDLED_EVENT_RETENTION_DAYS } from '../constants/client-notification-events.constants.js';

/**
 * Owns ClientNotificationEvent: the domain events already handled. Taking the mark in the
 * transaction that queues the emails and SMS of the event makes a redelivery send nothing.
 */
@Injectable()
export class ClientNotificationInbox {
  private readonly logger = new Logger(ClientNotificationInbox.name);

  constructor(private readonly db: DatabaseService) {}

  transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.db.$transaction(work);
  }

  /**
   * False when the event was handled already. A concurrent delivery waits on the row until
   * the first one commits or rolls back.
   */
  async claim(eventId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    const { count } = await tx.clientNotificationEvent.createMany({
      data: [{ eventId }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(): Promise<void> {
    const { count } = await this.db.clientNotificationEvent.deleteMany({
      where: {
        handledAt: { lt: subDays(new Date(), HANDLED_EVENT_RETENTION_DAYS) },
      },
    });
    if (count) this.logger.log(`old handled events removed: count=${count}`);
  }
}
