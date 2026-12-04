import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { SmsConnectionStatus, SmsMessageStatus } from '@prisma/client';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import {
  SMS_STATUS_BATCH,
  SMS_STATUS_PER_LOCATION,
  SMS_STATUS_WINDOW_MS,
} from '../constants/sms-queue.constants.js';
import { SmsFailureService } from '../services/sms-failure.service.js';
import { SmsMessageService } from '../services/sms-message.service.js';

/** Asks the services what became of sent SMS, for 48 hours after sending. */
@Injectable()
export class SmsStatusCron {
  private readonly logger = new Logger(SmsStatusCron.name);

  constructor(
    private readonly messages: SmsMessageService,
    private readonly connections: SmsConnectionFacade,
    private readonly failures: SmsFailureService,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async run(now = new Date()): Promise<number> {
    const since = new Date(now.getTime() - SMS_STATUS_WINDOW_MS);
    let finished = 0;
    for (const locationId of await this.messages.locationsAwaitingStatus(
      since,
    )) {
      finished += await this.checkLocation(locationId, since, now).catch(
        (error: unknown) => {
          this.logger.error(
            `SMS statuses failed: locationId=${locationId}`,
            error instanceof Error ? error.stack : String(error),
          );
          return 0;
        },
      );
    }
    if (finished) this.logger.log(`sms statuses final: count=${finished}`);
    return finished;
  }

  private async checkLocation(
    locationId: string,
    since: Date,
    now: Date,
  ): Promise<number> {
    const connection = await this.connections.active(locationId);
    if (!connection || connection.status !== SmsConnectionStatus.ACTIVE)
      return 0;
    // Ids of another service mean nothing to the current one.
    const pending = await this.messages.awaitingStatus(
      locationId,
      connection.provider,
      since,
      SMS_STATUS_PER_LOCATION,
    );
    let finished = 0;
    for (let i = 0; i < pending.length; i += SMS_STATUS_BATCH) {
      const batch = pending.slice(i, i + SMS_STATUS_BATCH);
      const statuses = await connection.gateway.statuses(
        batch.map((message) => message.providerMessageId!),
      );
      for (const message of batch) {
        const status = statuses.get(message.providerMessageId!);
        if (
          status !== SmsMessageStatus.DELIVERED &&
          status !== SmsMessageStatus.NOT_DELIVERED
        )
          continue;
        // Not delivered: `SmsMessageFailed` commits with the final status.
        const marked = await this.messages.transaction(async (tx) => {
          if (!(await this.messages.markFinal(message.id, status, now, tx)))
            return false;
          if (status === SmsMessageStatus.NOT_DELIVERED)
            await this.failures.publish(tx, message);
          return true;
        });
        if (marked) finished++;
      }
    }
    return finished;
  }
}
