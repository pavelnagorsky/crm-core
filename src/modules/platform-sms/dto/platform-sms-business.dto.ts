import { ApiProperty } from '@nestjs/swagger';

export class PlatformSmsBusinessDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}
