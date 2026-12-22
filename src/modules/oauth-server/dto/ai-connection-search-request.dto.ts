import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { AiConnectionOrderBy } from '../enums/ai-connection-order-by.enum.js';

export class AiConnectionSearchRequestDto extends PaginationRequestDto<AiConnectionOrderBy> {
  @ApiPropertyOptional({
    enum: AiConnectionOrderBy,
    enumName: 'AiConnectionOrderBy',
    default: AiConnectionOrderBy.CREATED_AT,
  })
  @IsOptional()
  @IsEnum(AiConnectionOrderBy)
  declare orderBy?: AiConnectionOrderBy;
}
