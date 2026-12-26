import { ApiProperty } from '@nestjs/swagger';

export class ClientAiCounterDto {
  @ApiProperty()
  used: number;

  @ApiProperty()
  limit: number;
}
