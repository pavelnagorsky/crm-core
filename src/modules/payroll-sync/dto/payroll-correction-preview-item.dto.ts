import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PayrollCorrectionPreview } from '../interfaces/payroll-correction-preview.interface.js';

/** A commission correction a booking action would put into an open period for a closed day. */
export class PayrollCorrectionPreviewItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ example: 'Анна' })
  staffName: string;

  @ApiSignedAmount({
    example: '-15.00',
    description:
      'Signed correction in the location currency: a minus takes commission back, a plus adds it.',
  })
  amount: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-05',
    description:
      'The first open day the correction lands on (the day of the change, or after the closed periods that cover it).',
  })
  placedOn: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-11-28',
    description: 'The day of the closed (approved or paid) period the commission belongs to.',
  })
  correctsEarnedOn: string;

  static fromPreview(preview: PayrollCorrectionPreview): PayrollCorrectionPreviewItemDto {
    const dto = new PayrollCorrectionPreviewItemDto();
    dto.staffId = preview.staffId;
    dto.staffName = preview.staffName;
    dto.amount = MoneyUtils.format(preview.amount);
    dto.placedOn = preview.placedOn;
    dto.correctsEarnedOn = preview.correctsEarnedOn;
    return dto;
  }
}
