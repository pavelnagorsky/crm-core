import { Injectable, Logger } from '@nestjs/common';
import { GroupSession } from '@prisma/client';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { GroupSeriesFacade } from '../../../group-sessions/group-series.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { MemberBookingsService } from './member-bookings.service.js';

/**
 * Books the permanent members for sessions added to their series, then opens those sessions for
 * online booking: a guest never takes the seat of a member (docs/companies-groups-tech.md, 6.3).
 * Goes by the state, so a repeat books nobody twice.
 */
@Injectable()
export class GroupSeriesFillService {
  private readonly logger = new Logger(GroupSeriesFillService.name);

  constructor(
    private readonly series: GroupSeriesFacade,
    private readonly locations: LocationService,
    private readonly bookings: MemberBookingsService,
  ) {}

  async fill(seriesId: string, sessionIds: readonly string[]): Promise<void> {
    await this.fillSessions(
      seriesId,
      await this.series.closedSessions(new Date(), sessionIds),
    );
  }

  /** Sessions an event in the dead letter queue left closed. Returns how many were opened. */
  async fillForgotten(): Promise<number> {
    const closed = await this.series.closedSessions(new Date());
    let opened = 0;
    for (const seriesId of new Set(closed.map((item) => item.seriesId!))) {
      const sessions = closed.filter((item) => item.seriesId === seriesId);
      try {
        await this.fillSessions(seriesId, sessions);
        opened += sessions.length;
        this.logger.warn(
          `series sessions opened late: seriesId=${seriesId} sessions=${sessions.length}`,
        );
      } catch (error) {
        this.logger.error(
          `series sessions not filled: seriesId=${seriesId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return opened;
  }

  private async fillSessions(
    seriesId: string,
    sessions: readonly GroupSession[],
  ): Promise<void> {
    if (sessions.length === 0) return;
    const { timezone } = await this.locations.getLocale(sessions[0].locationId);
    for (const member of await this.series.activeMembers(seriesId)) {
      const from = TimeUtils.dateOnlyStr(member.fromDate);
      const { skipped } = await this.bookings.book(
        member,
        sessions.filter(
          ({ startAt }) => TimeUtils.zonedDateStr(startAt, timezone) >= from,
        ),
        { actor: SYSTEM_ACTOR, allowOverbook: true, notifyClient: true },
      );
      for (const { sessionId, reason } of skipped) {
        // Edited twice while it was being booked: the queue tries again.
        if (reason === ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE.code)
          throw new Error(`Session ${sessionId} changed while being filled`);
        if (reason !== ErrorCode.BOOKING_GROUP_CLIENT_EXISTS.code)
          this.logger.warn(
            `series member not booked: memberId=${member.id} sessionId=${sessionId} reason=${reason}`,
          );
      }
    }
    await this.series.open(
      sessions.map((session) => session.id),
      new Date(),
    );
  }
}
