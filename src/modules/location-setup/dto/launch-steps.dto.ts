import { ApiProperty } from '@nestjs/swagger';

export class LaunchStepsDto {
  @ApiProperty({ type: Number, description: 'Active services of the location' })
  servicesCount: number;

  @ApiProperty({ type: Number, description: 'Active staff members' })
  staffCount: number;

  @ApiProperty({
    type: Number,
    description: 'Active staff members with at least one service',
  })
  staffWithServicesCount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The last shift day from today on; null without shifts',
  })
  scheduleUntil: string | null;
}
