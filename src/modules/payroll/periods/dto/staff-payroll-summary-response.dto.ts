import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { StaffPayrollSummary } from '../interfaces/staff-payroll-summary.interface.js';
import { StaffLastPaidPayrollDto } from './staff-last-paid-payroll.dto.js';
import { StaffPayrollAccruedDto } from './staff-payroll-accrued.dto.js';

export class StaffPayrollSummaryResponseDto {
  @ApiProperty({ type: () => StaffPayrollAccruedDto })
  accrued: StaffPayrollAccruedDto;

  @ApiProperty({ type: () => StaffLastPaidPayrollDto, nullable: true })
  lastPaid: StaffLastPaidPayrollDto | null;

  static fromSummary(
    summary: StaffPayrollSummary,
  ): StaffPayrollSummaryResponseDto {
    const dto = new StaffPayrollSummaryResponseDto();
    dto.accrued = {
      total: MoneyUtils.format(summary.accrued.total),
      currency: summary.accrued.currency,
      count: summary.accrued.count,
      outsidePeriodCount: summary.accrued.outsidePeriodCount,
    };
    dto.lastPaid = summary.lastPaid
      ? StaffLastPaidPayrollDto.fromEntity(summary.lastPaid)
      : null;
    return dto;
  }
}
