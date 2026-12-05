import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';

export class ClosedPayrollRangesRequestDto {
  @ApiProperty({
    type: String,
    required: false,
    example: '2026-11-28',
    description: 'Only periods that end on this day or later.',
  })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiProperty({
    type: String,
    required: false,
    example: '2026-12-05',
    description: 'Only periods that start on this day or earlier.',
  })
  @IsOptional()
  @IsDateString()
  to?: string;
}
