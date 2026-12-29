import { ApiProperty } from '@nestjs/swagger';
import { ReportTotalsDto } from './report-totals.dto.js';

export class LocationTotalsDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Центр' })
  name: string;

  @ApiProperty({ type: () => ReportTotalsDto })
  totals: ReportTotalsDto;
}
