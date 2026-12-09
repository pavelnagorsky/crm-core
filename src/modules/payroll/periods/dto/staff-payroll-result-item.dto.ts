import { ApiProperty } from '@nestjs/swagger';
import { PayrollPeriodStatus } from '@prisma/client';
import { ApiSignedAmount } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { StaffPayrollResultRow } from '../interfaces/staff-payroll-result-row.interface.js';

export class StaffPayrollResultItemDto {
  @ApiProperty({ type: String })
  periodId: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String })
  startDate: string;

  @ApiProperty({ type: String })
  endDate: string;

  @ApiProperty({ enum: PayrollPeriodStatus, enumName: 'PayrollPeriodStatus' })
  status: PayrollPeriodStatus;

  @ApiSignedAmount()
  totalAmount: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: Date, nullable: true })
  paidAt: Date | null;

  static fromEntity(row: StaffPayrollResultRow): StaffPayrollResultItemDto {
    const dto = new StaffPayrollResultItemDto();
    dto.periodId = row.periodId;
    dto.name = row.period.name;
    dto.startDate = TimeUtils.dateOnlyStr(row.period.startDate);
    dto.endDate = TimeUtils.dateOnlyStr(row.period.endDate);
    dto.status = row.period.status;
    dto.totalAmount = MoneyUtils.format(row.totalAmount);
    dto.currency = row.currency;
    dto.paidAt = row.period.paidAt;
    return dto;
  }
}
