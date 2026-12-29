import { ApiProperty } from '@nestjs/swagger';

export class DraftServiceDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Маникюр с покрытием' })
  title: string;

  @ApiProperty({
    example: 90,
    description: 'Of an hourly service: the usual length',
  })
  minutes: number;
}
