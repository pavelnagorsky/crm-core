import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSeriesStatus, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { LocationHoursService } from '../../../location/hours/services/location-hours.service.js';
import { GroupSessionScope } from '../../enums/group-session-scope.enum.js';
import { SessionChange } from '../../interfaces/session-change.interface.js';
import { SessionEditPlan } from '../../interfaces/session-edit-plan.interface.js';
import { SessionScopeRows } from '../../interfaces/session-scope-rows.interface.js';
import { planSessionEdit } from '../../rules/session-edit.rules.js';

/** Checks an edit and plans what it does, the same for a preview and for the write. */
@Injectable()
export class GroupSessionEditPlanner {
  constructor(private readonly hours: LocationHoursService) {}

  async plan(
    rows: SessionScopeRows,
    change: SessionChange,
    timezone: string,
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<SessionEditPlan> {
    const { session, series } = rows;
    const ruleChange =
      change.weekdays !== undefined || change.endsOn !== undefined;
    if (ruleChange && change.scope === GroupSessionScope.THIS)
      throw new AppException(ErrorCode.GROUP_SERIES_RULE_INVALID);
    if (series && series.status !== GroupSeriesStatus.ACTIVE)
      throw new AppException(
        ErrorCode.GROUP_SERIES_ENDED,
        HttpStatus.CONFLICT,
      );
    const from = TimeUtils.zonedDateStr(session.startAt, timezone);
    const closed =
      series && change.weekdays !== undefined
        ? await this.hours.closedDates(
            session.locationId,
            from,
            TimeUtils.dateOnlyStr(series.generatedUntil),
            tx,
          )
        : [];
    const plan = planSessionEdit(rows, change, timezone, now, new Set(closed));
    if (
      rows.sessions.length === plan.dropped.length &&
      plan.added.length === 0
    )
      throw new AppException(ErrorCode.GROUP_SERIES_RULE_INVALID);
    // A start moved into the past: nobody can come to it any more.
    if (
      plan.changed.some(
        ({ next, session: current }) =>
          next.startAt.getTime() !== current.startAt.getTime() &&
          next.startAt <= now,
      )
    )
      throw new AppException(
        ErrorCode.GROUP_SESSION_CLOSED,
        HttpStatus.CONFLICT,
      );
    return plan;
  }
}
