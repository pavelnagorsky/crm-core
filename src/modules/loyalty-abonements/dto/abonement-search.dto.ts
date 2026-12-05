import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { AbonementOrderBy } from '../enums/abonement-order-by.enum.js';
import { AbonementStatusFilter } from '../enums/abonement-status-filter.enum.js';
import { AbonementFilter } from '../interfaces/abonement-filter.interface.js';

export class AbonementSearchDto
  extends PaginationRequestDto<AbonementOrderBy>
  implements AbonementFilter
{
  @ApiProperty({ type: String, required: false, description: 'The number, or the name or phone of the client.' })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({
    enum: AbonementStatusFilter,
    enumName: 'AbonementStatusFilter',
    required: false,
    description: 'EXPIRING: ACTIVE with at most 14 days left; NOT_STARTED: the term has not started; FROZEN: a freeze over today.',
  })
  @IsOptional()
  @IsEnum(AbonementStatusFilter)
  status?: AbonementStatusFilter;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  templateId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false, description: 'The location the abonement was sold at.' })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiProperty({
    enum: AbonementOrderBy,
    enumName: 'AbonementOrderBy',
    required: false,
    description: 'Default issuedAt, newest first. validUntil: a term not started goes last.',
  })
  @IsOptional()
  @IsEnum(AbonementOrderBy)
  declare orderBy?: AbonementOrderBy;
}
