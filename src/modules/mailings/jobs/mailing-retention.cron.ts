import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { MailingRetentionService } from '../services/mailing-retention.service.js';

/** Phones are personal data: mailing sends and links keep 12 months, as the SMS log. */
@Injectable()
export class MailingRetentionCron {
  private readonly logger = new Logger(MailingRetentionCron.name);

  constructor(private readonly retention: MailingRetentionService) {}

  @ExclusiveCron('0 15 4 * * *')
  async run(): Promise<void> {
    const removed = await this.retention.purge(new Date());
    if (removed.sends + removed.links + removed.passes)
      this.logger.log(
        `old mailing rows removed: sends=${removed.sends} links=${removed.links} passes=${removed.passes}`,
      );
  }
}
