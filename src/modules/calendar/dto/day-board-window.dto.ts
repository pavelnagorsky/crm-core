import { ApiProperty } from '@nestjs/swagger';

export class DayBoardWindowDto {
  @ApiProperty({ type: String, example: '10:00' })
  from: string;

  @ApiProperty({ type: String, example: '19:00' })
  to: string;
}
