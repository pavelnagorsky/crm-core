import { ApiProperty } from '@nestjs/swagger';

export class CountChangeDto {
  @ApiProperty()
  current: number;

  @ApiProperty({ description: '30 days ago; for new ones, the 30 days before' })
  previous: number;
}
