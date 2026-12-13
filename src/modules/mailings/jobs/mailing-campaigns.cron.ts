import { Injectable } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { MailingCampaignsService } from '../services/mailing-campaigns.service.js';

/** Every minute: planned one-off mailings whose moment came, and mailings a lost process left sending. */
@Injectable()
export class MailingCampaignsCron {
  constructor(private readonly campaigns: MailingCampaignsService) {}

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async run(): Promise<void> {
    await this.campaigns.sendDue(new Date());
  }
}
