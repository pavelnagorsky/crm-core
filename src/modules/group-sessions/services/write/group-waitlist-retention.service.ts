import { Injectable } from '@nestjs/common';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../../database/database.service.js';
import { GROUP_WAITLIST_KEPT_DAYS } from '../../constants/group-sessions.constants.js';

/** Phones of the waitlist are personal data: they go some time after the session. */
@Injectable()
export class GroupWaitlistRetention {
  constructor(private readonly db: DatabaseService) {}

  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.groupWaitlistEntry.deleteMany({
      where: {
        session: { startAt: { lt: subDays(now, GROUP_WAITLIST_KEPT_DAYS) } },
      },
    });
    return count;
  }
}
