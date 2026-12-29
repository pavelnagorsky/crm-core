import { ApiProperty } from '@nestjs/swagger';

export class DraftDayDto {
  @ApiProperty({ example: '2026-12-05' })
  day: string;

  @ApiProperty({ description: 'There is free time' })
  free: boolean;
}
