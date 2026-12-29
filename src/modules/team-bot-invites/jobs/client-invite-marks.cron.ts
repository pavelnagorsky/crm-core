import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { ClientInviteMarks } from '../services/client-invite-marks.service.js';

@Injectable()
export class ClientInviteMarksCron {
  private readonly logger = new Logger(ClientInviteMarksCron.name);

  constructor(private readonly marks: ClientInviteMarks) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    const count = await this.marks.deleteOld();
    if (count) this.logger.log(`old invite marks removed: ${count}`);
  }
}
