import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { MailingSendDto } from './mailing-send.dto.js';

export class MailingSendSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: [MailingSendDto] })
  items: MailingSendDto[];

  constructor(items: MailingSendDto[], page: number, pageSize: number, total: number) {
    super(page, pageSize, total);
    this.items = items;
  }
}
