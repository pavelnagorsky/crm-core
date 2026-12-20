import { ApiProperty } from '@nestjs/swagger';

export class ChangedGroupSessionsDto {
  @ApiProperty({ type: Number })
  updated: number;

  @ApiProperty({ type: Number })
  cancelled: number;

  @ApiProperty({ type: Number })
  created: number;
}
