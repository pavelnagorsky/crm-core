import { ApiProperty } from '@nestjs/swagger';

export class FoundStaffDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Ольга' })
  name: string;

  @ApiProperty({ format: 'uuid' })
  locationId: string;
}
