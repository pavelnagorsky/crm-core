import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { GroupParticipantsSyncService } from './write/group-participants-sync.service.js';

/**
 * Bookings still behind their group session: an event in the dead letter queue left them there.
 * Nothing to do on an ordinary day, so every repair is a warning.
 */
@Injectable()
export class GroupParticipantsCron {
  private readonly logger = new Logger(GroupParticipantsCron.name);

  constructor(private readonly sync: GroupParticipantsSyncService) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async repair(): Promise<number> {
    let repaired = 0;
    for (const sessionId of await this.sync.sessionsBehind())
      try {
        const bookings = await this.sync.syncSession(sessionId);
        repaired += bookings;
        this.logger.warn(
          `participants repaired: sessionId=${sessionId} bookings=${bookings}`,
        );
      } catch (error) {
        this.logger.error(
          `participants not repaired: sessionId=${sessionId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    return repaired;
  }
}
