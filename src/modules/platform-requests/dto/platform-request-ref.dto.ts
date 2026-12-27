import { ApiProperty } from '@nestjs/swagger';

export class PlatformRequestRefDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;
}
