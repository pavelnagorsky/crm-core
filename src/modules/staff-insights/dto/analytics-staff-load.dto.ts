import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsStaffLoadDto {
  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: [Number], description: 'Occupancy percent per week, in the order of the weeks' })
  values: number[];
}
