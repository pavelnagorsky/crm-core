import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';

export class StaffPayrollSummaryRequestDto {
  @ApiProperty({
    type: String,
    example: '2026-12-01',
    description: 'First day of the accrual range, location calendar day.',
  })
  @IsDateString()
  from: string;

  @ApiProperty({
    type: String,
    example: '2026-12-06',
    description: 'Last day of the accrual range, inclusive.',
  })
  @IsDateString()
  to: string;
}
