import { ApiProperty } from '@nestjs/swagger';
import { AttentionItemDto } from './attention-item.dto.js';

export class AttentionResponseDto {
  @ApiProperty({ type: () => AttentionItemDto, isArray: true })
  items: AttentionItemDto[];

  constructor(items: AttentionItemDto[]) {
    this.items = items;
  }
}
