import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsDefined, IsEnum, IsUUID, ValidateIf, ValidateNested } from 'class-validator';
import { HistoryStepType } from '../enums/history-step-type.enum.js';
import { HistoryBookStepDto } from './history-book-step.dto.js';
import { HistoryCancelStepDto } from './history-cancel-step.dto.js';
import { HistoryFinishStepDto } from './history-finish-step.dto.js';

export class HistoryStepDto {
  @ApiProperty({ enum: HistoryStepType, enumName: 'HistoryStepType' })
  @IsEnum(HistoryStepType)
  type: HistoryStepType;

  @ApiProperty({ type: String, format: 'date-time', description: 'When it happened.' })
  @IsDateString()
  at: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'The visit in the plan, one for all its steps: a repeat changes nothing.',
  })
  @IsUUID()
  key: string;

  @ApiProperty({ type: () => HistoryBookStepDto, required: false, description: 'With BOOK' })
  @ValidateIf((step: HistoryStepDto) => step.type === HistoryStepType.BOOK)
  @IsDefined()
  @ValidateNested()
  @Type(() => HistoryBookStepDto)
  book?: HistoryBookStepDto;

  @ApiProperty({ type: () => HistoryFinishStepDto, required: false, description: 'With FINISH' })
  @ValidateIf((step: HistoryStepDto) => step.type === HistoryStepType.FINISH)
  @IsDefined()
  @ValidateNested()
  @Type(() => HistoryFinishStepDto)
  finish?: HistoryFinishStepDto;

  @ApiProperty({ type: () => HistoryCancelStepDto, required: false, description: 'With CANCEL' })
  @ValidateIf((step: HistoryStepDto) => step.type === HistoryStepType.CANCEL)
  @IsDefined()
  @ValidateNested()
  @Type(() => HistoryCancelStepDto)
  cancel?: HistoryCancelStepDto;
}
