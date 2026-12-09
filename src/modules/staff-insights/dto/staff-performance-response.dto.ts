import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { StaffPerformance } from '../interfaces/staff-performance.interface.js';
import { StaffPerformanceItemDto } from './staff-performance-item.dto.js';

export class StaffPerformanceResponseDto {
  @ApiProperty({ type: () => StaffPerformanceItemDto, isArray: true })
  items: StaffPerformanceItemDto[];

  @ApiSignedAmount({
    nullable: true,
    description:
      'Products without a seller and the loyalty adjustment. With the rows it adds up to the analytics revenue. Null when staffIds is given.',
  })
  withoutStaffRevenue: string | null;

  static fromPerformance(
    performance: StaffPerformance,
  ): StaffPerformanceResponseDto {
    const dto = new StaffPerformanceResponseDto();
    dto.items = performance.rows.map((row) =>
      StaffPerformanceItemDto.fromRow(row, performance.currency),
    );
    dto.withoutStaffRevenue = performance.withoutStaffRevenue
      ? MoneyUtils.format(performance.withoutStaffRevenue)
      : null;
    return dto;
  }
}
