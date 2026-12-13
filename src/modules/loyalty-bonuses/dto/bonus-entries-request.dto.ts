import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { BONUS_ENTRIES_PAGE_SIZE } from '../constants/loyalty-bonuses.constants.js';

/** A page of the bonus journal of a client, newest line first. */
export class BonusEntriesRequestDto {
  @ApiProperty({ type: Number, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiProperty({ type: Number, default: BONUS_ENTRIES_PAGE_SIZE, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = BONUS_ENTRIES_PAGE_SIZE;
}
