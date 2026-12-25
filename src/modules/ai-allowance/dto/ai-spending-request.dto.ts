import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

export class AiSpendingRequestDto {
  @ApiProperty({ example: '2026-12' })
  @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/)
  month: string;
}
