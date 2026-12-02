import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { SmsMessageDto } from './sms-message.dto.js';

export class SmsMessageSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => SmsMessageDto, isArray: true })
  items: SmsMessageDto[];

  constructor(
    items: SmsMessageDto[],
    page: number,
    pageSize: number,
    totalItems: number,
    isExport = false,
  ) {
    super(page, pageSize, totalItems, isExport);
    this.items = items;
  }
}
