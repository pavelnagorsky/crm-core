import { ApiProperty } from '@nestjs/swagger';

export class AiPersonUsageDto {
  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  requests: number;
}
