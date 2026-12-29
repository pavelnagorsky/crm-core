import { ForbiddenException, Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { mapLimit } from '../../../shared/async/map-limit.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { seesOwnPay } from '../../access/utils/sees-own-pay.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { LocationService } from '../../location/services/location.service.js';
import { PayrollFacade } from '../../payroll/payroll.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { LOCATIONS_AT_ONCE } from '../constants/team-bot-reports.constants.js';
import { ReportPeriod } from '../enums/report-period.enum.js';
import { EarningsReport } from '../interfaces/earnings-report.interface.js';
import { reportRange } from '../rules/report-ranges.js';

/** «Мой заработок»: what is accrued, as «Моя работа» of the cabinet counts it. */
@Injectable()
export class TeamBotEarnings {
  constructor(
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly payroll: PayrollFacade,
    private readonly chat: TelegramChatAccess,
  ) {}

  /** By location: a person may work in several. */
  async read(
    brandId: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<EarningsReport[]> {
    await this.chat.assertOpen(token, brandId, now);
    const [locations, profiles] = await Promise.all([
      this.locations.listByBrand(brandId),
      this.staff.accessProfilesForUser(token.sub),
    ]);
    const work = locations.flatMap((location) => {
      const profile = profiles.find((row) => row.locationId === location.id);
      return profile && seesOwnPay(token, { brandId, locationId: location.id })
        ? [{ location, staffId: profile.id }]
        : [];
    });
    if (!work.length) throw new ForbiddenException();
    return mapLimit(work, LOCATIONS_AT_ONCE, ({ location, staffId }) =>
      this.of(location, staffId, now),
    );
  }

  private async of(
    { id, name, timezone }: Location,
    staffId: string,
    now: Date,
  ): Promise<EarningsReport> {
    const day = TimeUtils.zonedDateStr(now, timezone);
    const [today, week, month] = await Promise.all(
      [ReportPeriod.TODAY, ReportPeriod.WEEK, ReportPeriod.MONTH].map(
        async (period) => {
          const range = reportRange(period, day);
          const { accrued, lastPaid } = await this.payroll.staffSummary(
            id,
            staffId,
            range.from,
            range.to,
          );
          return { ...range, ...accrued, lastPaid };
        },
      ),
    );
    return {
      locationId: id,
      name,
      currency: today.currency,
      today,
      week,
      month,
      lastPaid: today.lastPaid,
    };
  }
}
