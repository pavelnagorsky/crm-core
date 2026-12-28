import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { HISTORY_PAGE_STATS_MAX } from '../constants/history-import.constants.js';
import { HistoryPageStatDto } from './history-page-stat.dto.js';
import { HistoryRunDto } from './history-run.dto.js';

export class HistoryPageStatsDto extends HistoryRunDto {
  @ApiProperty({
    type: () => HistoryPageStatDto,
    isArray: true,
    description: 'One row per page, hour and source: it replaces what was there.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(HISTORY_PAGE_STATS_MAX)
  @ValidateNested({ each: true })
  @Type(() => HistoryPageStatDto)
  stats: HistoryPageStatDto[];
}
