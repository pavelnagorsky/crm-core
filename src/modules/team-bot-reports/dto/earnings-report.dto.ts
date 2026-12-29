import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AccruedPay } from '../interfaces/accrued-pay.interface.js';
import { EarningsReport } from '../interfaces/earnings-report.interface.js';
import { EarningsPeriodDto } from './earnings-period.dto.js';
import { LastPayoutDto } from './last-payout.dto.js';

export class EarningsReportDto {
  @ApiProperty({ format: 'uuid' })
  locationId: string;

  @ApiProperty({ example: 'Центр' })
  name: string;

  @ApiProperty({ type: () => EarningsPeriodDto })
  today: EarningsPeriodDto;

  @ApiProperty({
    type: () => EarningsPeriodDto,
    description: 'From Monday to today',
  })
  week: EarningsPeriodDto;

  @ApiProperty({
    type: () => EarningsPeriodDto,
    description: 'From the first day of the month to today',
  })
  month: EarningsPeriodDto;

  @ApiProperty({ type: () => LastPayoutDto, nullable: true })
  lastPayout: LastPayoutDto | null;

  static from({
    locationId,
    name,
    currency,
    today,
    week,
    month,
    lastPaid,
  }: EarningsReport): EarningsReportDto {
    const money = (amount: AccruedPay['total']) =>
      MoneyUtils.formatCurrency(MoneyUtils.format(amount), currency);
    const period = ({ from, to, total, count }: AccruedPay) => ({
      from,
      to,
      total: money(total),
      count,
    });
    return {
      locationId,
      name,
      today: period(today),
      week: period(week),
      month: period(month),
      lastPayout: lastPaid && {
        from: TimeUtils.dateOnlyStr(lastPaid.startDate),
        to: TimeUtils.dateOnlyStr(lastPaid.endDate),
        total: money(lastPaid.total),
      },
    };
  }
}
