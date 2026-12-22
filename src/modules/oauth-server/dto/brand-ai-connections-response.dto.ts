import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { AiConnectionListScope } from '../enums/ai-connection-list-scope.enum.js';
import { AiConnectionItemDto } from './ai-connection-item.dto.js';

export class BrandAiConnectionsResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => AiConnectionItemDto, isArray: true })
  items: AiConnectionItemDto[];

  @ApiProperty({
    enum: AiConnectionListScope,
    enumName: 'AiConnectionListScope',
    description:
      "own - only the person's connections («Показаны ваши подключения»); all - the whole brand",
  })
  scope: AiConnectionListScope;

  constructor(
    items: AiConnectionItemDto[],
    scope: AiConnectionListScope,
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
    this.scope = scope;
  }
}
