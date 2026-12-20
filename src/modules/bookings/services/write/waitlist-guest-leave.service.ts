import { Injectable } from '@nestjs/common';
import { GroupWaitlistEntry, GroupWaitlistStatus } from '@prisma/client';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';

/** «Выйти из листа» by the waitlist link. Safe to repeat; 409 WAITLIST_ENTRY_CLOSED once booked. */
@Injectable()
export class WaitlistGuestLeaveService {
  constructor(private readonly waitlists: GroupWaitlistFacade) {}

  leave(entry: GroupWaitlistEntry): Promise<GroupWaitlistEntry> {
    return this.waitlists.close(
      entry,
      { status: GroupWaitlistStatus.LEFT },
      {
        name: [entry.firstName, entry.lastName]
          .filter((part) => part.trim())
          .join(' '),
        role: AuditActorRole.CLIENT,
      },
    );
  }
}
