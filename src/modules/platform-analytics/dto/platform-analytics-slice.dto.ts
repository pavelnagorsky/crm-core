import { ApiProperty } from '@nestjs/swagger';

/** One value of a breakdown. */
export class PlatformAnalyticsSliceDto {
  @ApiProperty({
    description: 'The bucket of the drill',
    example: 'INSTAGRAM',
  })
  key: string;

  @ApiProperty()
  count: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Whole percent; null: fewer than 20 in the base',
  })
  share: number | null;
}
