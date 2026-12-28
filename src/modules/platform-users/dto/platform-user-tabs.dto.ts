import { ApiProperty } from '@nestjs/swagger';

export class PlatformUserTabsDto {
  @ApiProperty()
  all: number;

  @ApiProperty()
  owners: number;

  @ApiProperty()
  staff: number;

  @ApiProperty({ description: 'Without a business' })
  none: number;
}
