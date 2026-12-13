import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { BonusAccountOrderBy } from '../enums/bonus-account-order-by.enum.js';
import { BonusBalanceFilter } from '../enums/bonus-balance-filter.enum.js';
import { BonusAccountFilter } from '../interfaces/bonus-account-filter.interface.js';

export class BonusAccountSearchDto
  extends PaginationRequestDto<BonusAccountOrderBy>
  implements BonusAccountFilter
{
  @ApiProperty({ type: String, required: false, description: 'Name or phone of the client.' })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false, description: 'The first level also matches accounts without a level.' })
  @IsOptional()
  @IsUUID()
  levelId?: string;

  @ApiProperty({
    enum: BonusBalanceFilter,
    enumName: 'BonusBalanceFilter',
    required: false,
    description: 'EXPIRING: the balance burns in the next 14 days.',
  })
  @IsOptional()
  @IsEnum(BonusBalanceFilter)
  balance?: BonusBalanceFilter;

  @ApiProperty({
    enum: BonusAccountOrderBy,
    enumName: 'BonusAccountOrderBy',
    required: false,
    description: 'Default balance, largest first; empty values go last.',
  })
  @IsOptional()
  @IsEnum(BonusAccountOrderBy)
  declare orderBy?: BonusAccountOrderBy;
}
