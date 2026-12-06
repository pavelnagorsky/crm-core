import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { UncountedStaffEarnings } from '../../earnings/interfaces/uncounted-staff-earnings.interface.js';
import { PayrollUncountedStaffDto } from './payroll-uncounted-staff.dto.js';

/**
 * Earnings of a calculated period's days written after its calculation. «Пересчитать» counts
 * them; «Утвердить» moves them to the next open period as corrections.
 */
export class PayrollUncountedEarningsResponseDto {
  @ApiSignedAmount()
  total: string;

  @ApiProperty({ type: () => PayrollUncountedStaffDto, isArray: true })
  staff: PayrollUncountedStaffDto[];

  static fromEntities(
    entities: UncountedStaffEarnings[],
  ): PayrollUncountedEarningsResponseDto {
    const dto = new PayrollUncountedEarningsResponseDto();
    dto.total = MoneyUtils.format(
      entities.reduce(
        (sum, entity) => sum.plus(entity.amount),
        MoneyUtils.decimal(0),
      ),
    );
    dto.staff = entities.map(PayrollUncountedStaffDto.fromEntity);
    return dto;
  }
}
