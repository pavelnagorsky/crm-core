import { ApiProperty } from '@nestjs/swagger';
import { PayrollCorrectionPreviewItemDto } from './payroll-correction-preview-item.dto.js';

export class PayrollCorrectionPreviewResponseDto {
  @ApiProperty({
    type: () => PayrollCorrectionPreviewItemDto,
    isArray: true,
    description:
      'By master, landing day and corrected day; zero sums dropped. Empty: the action changes nothing in a closed period, show no warning.',
  })
  corrections: PayrollCorrectionPreviewItemDto[];
}
