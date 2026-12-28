import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { HISTORY_STEPS_MAX } from '../constants/history-import.constants.js';
import { HistoryRunDto } from './history-run.dto.js';
import { HistoryStepDto } from './history-step.dto.js';

export class HistoryStepsDto extends HistoryRunDto {
  @ApiProperty({ type: () => HistoryStepDto, isArray: true, description: 'In the order of time.' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(HISTORY_STEPS_MAX)
  @ValidateNested({ each: true })
  @Type(() => HistoryStepDto)
  steps: HistoryStepDto[];
}
