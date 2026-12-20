import { ApiProperty } from '@nestjs/swagger';

export class LaunchStepsDto {
  @ApiProperty({ type: Number, description: 'Active services of the location' })
  servicesCount: number;

  @ApiProperty({
    type: Number,
    description: 'Active people (staff of kind PERSON)',
  })
  staffCount: number;

  @ApiProperty({
    type: Number,
    description: 'Active people with at least one service',
  })
  staffWithServicesCount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'The last shift day of a person from today on; null without shifts',
  })
  scheduleUntil: string | null;

  @ApiProperty({
    type: Number,
    description: 'Active resources (staff of kind RESOURCE)',
  })
  resourceCount: number;

  @ApiProperty({
    type: Number,
    description:
      'Active resources with at least one service: they work by the location hours',
  })
  resourcesWithServicesCount: number;

  @ApiProperty({
    type: Boolean,
    description:
      'The location has hours: the usual week or open special hours ahead',
  })
  hasHours: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'A group session is ahead: a studio with classes only needs no shifts',
  })
  hasUpcomingSessions: boolean;
}
