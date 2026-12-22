import { ApiProperty } from '@nestjs/swagger';

export class AiConnectionLocationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}
