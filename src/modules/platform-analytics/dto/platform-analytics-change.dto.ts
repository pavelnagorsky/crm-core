import { ApiProperty } from '@nestjs/swagger';

export class PlatformAnalyticsChangeDto {
  @ApiProperty()
  current: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'In the previous period, or right before this one for a state; null: nothing to compare with',
  })
  previous: number | null;
}
