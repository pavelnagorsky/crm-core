import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { HistoryRunDto } from './history-run.dto.js';

export class AdvanceHistoryDto extends HistoryRunDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Everything before this moment is filled: nothing earlier is accepted after.',
  })
  @IsDateString()
  to: string;
}
