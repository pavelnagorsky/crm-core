import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../../shared/dto/pagination-response.dto.js';
import { StaffPayrollResultItemDto } from './staff-payroll-result-item.dto.js';

export class StaffPayrollResultSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => StaffPayrollResultItemDto, isArray: true })
  items: StaffPayrollResultItemDto[];

  constructor(
    items: StaffPayrollResultItemDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
