import { ApiProperty } from '@nestjs/swagger';
import { StaffPerformanceRow } from '../interfaces/staff-performance-row.interface.js';
import { StaffPerformanceMetricsDto } from './staff-performance-metrics.dto.js';

export class StaffPerformanceItemDto extends StaffPerformanceMetricsDto {
  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({
    type: () => StaffPerformanceMetricsDto,
    nullable: true,
    description: 'The period of the same length right before; null without compare.',
  })
  previous: StaffPerformanceMetricsDto | null;

  static fromRow(row: StaffPerformanceRow, currency: string): StaffPerformanceItemDto {
    const dto = Object.assign(
      new StaffPerformanceItemDto(),
      StaffPerformanceMetricsDto.fromMetrics(row.current),
    );
    dto.staffId = row.staffId;
    dto.currency = currency;
    dto.previous = row.previous
      ? StaffPerformanceMetricsDto.fromMetrics(row.previous)
      : null;
    return dto;
  }
}
