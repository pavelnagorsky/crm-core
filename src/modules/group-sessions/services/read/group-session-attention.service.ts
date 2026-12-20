import { Injectable } from '@nestjs/common';
import { GroupSessionStatus, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { SessionStaffProblem } from '../../enums/session-staff-problem.enum.js';
import { SessionAttention } from '../../interfaces/session-attention.interface.js';
import { overlappingSessionIds } from '../../rules/overlapping-sessions.rules.js';

/**
 * Future sessions whose staff member may not lead them: the nightly generator makes a session over anything, and a
 * day off, a block or a dismissal may come after it. The schedule is made 12 weeks ahead, so the list is short.
 */
@Injectable()
export class GroupSessionAttentionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly calendar: CalendarFacade,
  ) {}

  async read(
    locationId: string,
    timezone: string,
    now: Date,
  ): Promise<SessionAttention> {
    const sessions = await this.db.groupSession.findMany({
      where: {
        locationId,
        status: GroupSessionStatus.SCHEDULED,
        startAt: { gt: now },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        staffId: true,
        serviceId: true,
        startAt: true,
        endAt: true,
        service: { select: { title: true } },
        staff: {
          select: {
            name: true,
            status: true,
            staffServices: { select: { serviceId: true } },
          },
        },
      },
    });
    if (sessions.length === 0) return { count: 0, first: null };
    const conflicts = await this.calendar.staffTimeConflicts(
      locationId,
      sessions,
      timezone,
      { excludeSessionIds: sessions.map((session) => session.id) },
    );
    const busy = overlappingSessionIds(sessions);
    for (const { item } of conflicts) busy.add(item.id);
    const troubled = sessions.flatMap((session) => {
      const problem = this.problem(session, busy);
      return problem ? [{ session, problem }] : [];
    });
    const first = troubled[0];
    return {
      count: troubled.length,
      first: first
        ? {
            sessionId: first.session.id,
            serviceTitle: first.session.service.title,
            staffName: first.session.staff.name,
            startAt: first.session.startAt,
            problem: first.problem,
          }
        : null,
    };
  }

  private problem(
    session: {
      id: string;
      serviceId: string;
      staff: { status: StaffStatus; staffServices: { serviceId: string }[] };
    },
    busy: ReadonlySet<string>,
  ): SessionStaffProblem | null {
    if (session.staff.status !== StaffStatus.ACTIVE)
      return SessionStaffProblem.INACTIVE;
    if (
      !session.staff.staffServices.some(
        ({ serviceId }) => serviceId === session.serviceId,
      )
    )
      return SessionStaffProblem.NOT_PERFORMING;
    return busy.has(session.id) ? SessionStaffProblem.BUSY : null;
  }
}
