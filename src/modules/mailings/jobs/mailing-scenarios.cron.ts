import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { MailingScenarioPassService } from '../services/mailing-scenario-pass.service.js';

/** Every 15 minutes: locations where 11:00 has come and today's scenario pass is not done. */
@Injectable()
export class MailingScenariosCron {
  private readonly logger = new Logger(MailingScenariosCron.name);

  constructor(private readonly passes: MailingScenarioPassService) {}

  @ExclusiveCron('0 */15 * * * *')
  async run(): Promise<void> {
    const now = new Date();
    for (const brandId of await this.passes.brandIds()) {
      try {
        await this.passes.passBrand(brandId, now);
      } catch (error) {
        this.logger.error(
          `mailing pass failed: brandId=${brandId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }
}
