import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';

export class PaymentsSummaryRequestDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Inclusive',
  })
  @IsDateString()
  from: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Exclusive',
  })
  @IsDateString()
  to: string;
}
