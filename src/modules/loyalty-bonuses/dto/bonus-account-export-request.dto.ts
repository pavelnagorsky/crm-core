import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { BonusAccountOrderBy } from '../enums/bonus-account-order-by.enum.js';
import { BonusBalanceFilter } from '../enums/bonus-balance-filter.enum.js';
import { BonusAccountFilter } from '../interfaces/bonus-account-filter.interface.js';

/** The filters of the bonus accounts list, without a page: its export. */
export class BonusAccountExportRequestDto implements BonusAccountFilter {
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
  orderBy?: BonusAccountOrderBy;

  @ApiProperty({ enum: OrderDirection, enumName: 'OrderDirection', required: false })
  @IsOptional()
  @IsEnum(OrderDirection)
  orderDirection?: OrderDirection;
}
