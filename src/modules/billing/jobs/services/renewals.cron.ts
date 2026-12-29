import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { RenewalRunService } from '../../renewals/services/renewal-run.service.js';

/** Auto-renewal. Before the reminders of the same quarter of an hour: they are not for those whose card is charged. */
@Injectable()
export class RenewalsCron {
  private readonly logger = new Logger(RenewalsCron.name);

  constructor(private readonly renewals: RenewalRunService) {}

  @ExclusiveCron('0 13/15 * * * *')
  async renew(now = new Date()): Promise<number> {
    const charged = await this.renewals.run(now);
    if (charged) this.logger.log(`cards charged: ${charged}`);
    return charged;
  }
}
