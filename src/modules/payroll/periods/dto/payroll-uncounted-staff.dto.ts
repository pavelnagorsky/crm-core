import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { UncountedStaffEarnings } from '../../earnings/interfaces/uncounted-staff-earnings.interface.js';

export class PayrollUncountedStaffDto {
  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null for a staff member no longer in the location.',
  })
  staffName: string | null;

  @ApiSignedAmount()
  amount: string;

  static fromEntity(entity: UncountedStaffEarnings): PayrollUncountedStaffDto {
    const dto = new PayrollUncountedStaffDto();
    dto.staffId = entity.staffId;
    dto.staffName = entity.staffName;
    dto.amount = MoneyUtils.format(entity.amount);
    return dto;
  }
}
