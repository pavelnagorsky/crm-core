import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { StaffLastPaidPayroll } from '../interfaces/staff-last-paid-payroll.interface.js';

export class StaffLastPaidPayrollDto {
  @ApiProperty({ type: String })
  periodId: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String })
  startDate: string;

  @ApiProperty({ type: String })
  endDate: string;

  @ApiProperty({ type: Date })
  paidAt: Date;

  @ApiSignedAmount()
  total: string;

  static fromEntity(paid: StaffLastPaidPayroll): StaffLastPaidPayrollDto {
    const dto = new StaffLastPaidPayrollDto();
    dto.periodId = paid.periodId;
    dto.name = paid.name;
    dto.startDate = TimeUtils.dateOnlyStr(paid.startDate);
    dto.endDate = TimeUtils.dateOnlyStr(paid.endDate);
    dto.paidAt = paid.paidAt;
    dto.total = MoneyUtils.format(paid.total);
    return dto;
  }
}
