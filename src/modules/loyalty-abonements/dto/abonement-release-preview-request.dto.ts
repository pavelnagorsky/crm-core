import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { AbonementReleaseOperation } from '../enums/abonement-release-operation.enum.js';

export class AbonementReleasePreviewRequestDto {
  @ApiProperty({ enum: AbonementReleaseOperation, enumName: 'AbonementReleaseOperation' })
  @IsEnum(AbonementReleaseOperation)
  operation: AbonementReleaseOperation;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    description: 'FREEZE: the first frozen day (required).',
  })
  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    description: 'FREEZE: the last frozen day (required).',
  })
  @IsOptional()
  @IsCalendarDate()
  to?: string;
}
