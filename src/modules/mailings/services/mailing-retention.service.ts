import { Injectable } from '@nestjs/common';
import { subDays, subMonths } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { MAILING_PASS_RETENTION_DAYS, MAILING_RETENTION_MONTHS } from '../constants/mailing.constants.js';

/** Sends and links live as long as the SMS log (12 months); passes only for the catch-up. */
@Injectable()
export class MailingRetentionService {
  constructor(private readonly db: DatabaseService) {}

  async purge(now: Date): Promise<{ sends: number; links: number; passes: number }> {
    const before = subMonths(now, MAILING_RETENTION_MONTHS);
    const [sends, links, passes] = await Promise.all([
      this.db.mailingSend.deleteMany({ where: { createdAt: { lt: before } } }),
      this.db.mailingLink.deleteMany({ where: { createdAt: { lt: before } } }),
      this.db.mailingPass.deleteMany({
        where: { createdAt: { lt: subDays(now, MAILING_PASS_RETENTION_DAYS) } },
      }),
    ]);
    return { sends: sends.count, links: links.count, passes: passes.count };
  }
}
