import { ApiProperty } from '@nestjs/swagger';

export class StaffSeatsDto {
  @ApiProperty({ type: Number, description: 'Active staff of the brand.' })
  used: number;

  @ApiProperty({ type: Number, description: 'Staff seats of the plan.' })
  limit: number;
}
