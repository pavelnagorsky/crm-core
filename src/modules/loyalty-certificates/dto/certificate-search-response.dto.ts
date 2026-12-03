import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { CertificateListItemDto } from './certificate-list-item.dto.js';

export class CertificateSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => CertificateListItemDto, isArray: true })
  items: CertificateListItemDto[];

  constructor(
    items: CertificateListItemDto[],
    page: number,
    pageSize: number,
    totalItems: number,
    isExport = false,
  ) {
    super(page, pageSize, totalItems, isExport);
    this.items = items;
  }
}
