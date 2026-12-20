import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { LocationHoursService } from '../../../location/hours/services/location-hours.service.js';
import { GROUP_SERIES_HORIZON_DAYS } from '../../constants/group-sessions.constants.js';
import { GroupSessionRepeatDto } from '../../dto/group-session-repeat.dto.js';
import { SessionPlan } from '../../interfaces/session-plan.interface.js';
import { seriesDates } from '../../rules/series-dates.rules.js';

type Tx = Prisma.TransactionClient;

/** Which days a new session or series takes, without the days the location is closed. */
@Injectable()
export class GroupSessionPlanner {
  constructor(private readonly hours: LocationHoursService) {}

  async single(
    tx: Tx,
    locationId: string,
    date: string,
  ): Promise<SessionPlan> {
    const closed = await this.hours.closedDates(locationId, date, date, tx);
    if (closed.length > 0)
      throw new AppException(
        ErrorCode.GROUP_SESSION_LOCATION_CLOSED,
        HttpStatus.CONFLICT,
      );
    return { dates: [date], closedDates: [], rule: null };
  }

  /**
   * The first weeks of a series. 400 GROUP_SERIES_RULE_INVALID when it starts in the past or
   * gives no day.
   */
  async series(
    tx: Tx,
    locationId: string,
    repeat: GroupSessionRepeatDto,
    startsOn: string,
    today: string,
  ): Promise<SessionPlan> {
    const weekdays = [...repeat.weekdays].sort((a, b) => a - b);
    const endsOn = repeat.until ?? null;
    if (startsOn < today || (endsOn !== null && endsOn < startsOn))
      throw new AppException(ErrorCode.GROUP_SERIES_RULE_INVALID);
    const horizon = TimeUtils.addDaysStr(startsOn, GROUP_SERIES_HORIZON_DAYS);
    const last = endsOn !== null && endsOn < horizon ? endsOn : horizon;
    const ruled = seriesDates(
      { weekdays, startsOn, endsOn },
      startsOn,
      last,
    );
    const closed = new Set(
      await this.hours.closedDates(locationId, startsOn, last, tx),
    );
    const dates = ruled.filter((date) => !closed.has(date));
    if (dates.length === 0)
      throw new AppException(ErrorCode.GROUP_SERIES_RULE_INVALID);
    return {
      dates,
      closedDates: ruled.filter((date) => closed.has(date)),
      rule: {
        weekdays,
        startsOn: TimeUtils.dateOnly(startsOn),
        endsOn: endsOn === null ? null : TimeUtils.dateOnly(endsOn),
        generatedUntil: TimeUtils.dateOnly(last),
      },
    };
  }
}
