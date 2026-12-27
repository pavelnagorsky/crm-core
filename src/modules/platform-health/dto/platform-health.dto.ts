import { ApiProperty } from '@nestjs/swagger';
import { IMonitoringConfig } from '../../../config/interfaces/monitoring-config.interface.js';
import { HealthReport } from '../interfaces/health-report.interface.js';
import { HealthRowDto } from './health-row.dto.js';

export class PlatformHealthDto {
  @ApiProperty({ type: () => HealthRowDto, isArray: true })
  rows: HealthRowDto[];

  @ApiProperty({ type: Date })
  checkedAt: Date;

  @ApiProperty({ description: 'Alerts go to an email or Telegram' })
  alertsConfigured: boolean;

  @ApiProperty({ type: String, nullable: true })
  grafanaUrl: string | null;

  static fromReport(
    report: HealthReport,
    monitoring: IMonitoringConfig,
  ): PlatformHealthDto {
    const dto = new PlatformHealthDto();
    dto.rows = report.rows.map((row) => HealthRowDto.fromRow(row));
    dto.checkedAt = report.checkedAt;
    dto.alertsConfigured = monitoring.alertsConfigured;
    dto.grafanaUrl = monitoring.grafanaPublicUrl ?? null;
    return dto;
  }
}
