import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { HISTORY_CLIENTS_MAX } from '../constants/history-import.constants.js';
import { HistoryClientDto } from './history-client.dto.js';
import { HistoryRunDto } from './history-run.dto.js';

export class HistoryClientsDto extends HistoryRunDto {
  @ApiProperty({ type: () => HistoryClientDto, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(HISTORY_CLIENTS_MAX)
  @ValidateNested({ each: true })
  @Type(() => HistoryClientDto)
  clients: HistoryClientDto[];
}
