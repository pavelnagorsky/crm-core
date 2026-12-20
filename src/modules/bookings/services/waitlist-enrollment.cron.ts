import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { GroupWaitlistFacade } from '../../group-sessions/group-waitlist.facade.js';
import { WaitlistEnrollmentService } from './write/waitlist-enrollment.service.js';

/**
 * Free seats a waitlist did not get: an event in the dead letter queue left them there. Nothing to
 * do on an ordinary day, so every booking made here is a warning.
 */
@Injectable()
export class WaitlistEnrollmentCron {
  private readonly logger = new Logger(WaitlistEnrollmentCron.name);

  constructor(
    private readonly waitlists: GroupWaitlistFacade,
    private readonly enrollment: WaitlistEnrollmentService,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async repair(now = new Date()): Promise<number> {
    let repaired = 0;
    for (const sessionId of await this.waitlists.sessionsWaiting(now))
      try {
        const booked = await this.enrollment.enroll(sessionId);
        if (booked === 0) continue;
        repaired += booked;
        this.logger.warn(
          `waitlist repaired: sessionId=${sessionId} booked=${booked}`,
        );
      } catch (error) {
        this.logger.error(
          `waitlist not repaired: sessionId=${sessionId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    return repaired;
  }
}
