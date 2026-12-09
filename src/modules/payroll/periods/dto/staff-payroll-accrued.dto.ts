import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../../shared/decorators/api-decimal.decorator.js';

export class StaffPayrollAccruedDto {
  @ApiSignedAmount()
  total: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: Number, description: 'Earnings of the range.' })
  count: number;

  @ApiProperty({
    type: Number,
    description:
      'Of them, earnings on days no payroll period covers yet (any period status).',
  })
  outsidePeriodCount: number;
}
