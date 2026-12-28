import { ApiProperty, PickType } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { PlatformSmsOutcome } from '../enums/platform-sms-outcome.enum.js';
import { PlatformSmsFilter } from '../interfaces/platform-sms-filter.interface.js';

export class PlatformSmsRequestDto
  extends PickType(PaginationRequestDto, ['page', 'pageSize'] as const)
  implements PlatformSmsFilter
{
  @ApiProperty({
    format: 'date-time',
    description: 'By the time of sending; not sent yet - of creation',
  })
  @IsDateString()
  from: string;

  @ApiProperty({ format: 'date-time', description: 'Included' })
  @IsDateString()
  to: string;

  @ApiProperty({
    required: false,
    maxLength: 100,
    description: 'Last digits of the phone, three or more, or the business',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({
    enum: PlatformSmsOutcome,
    enumName: 'PlatformSmsOutcome',
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformSmsOutcome)
  outcome?: PlatformSmsOutcome;
}
