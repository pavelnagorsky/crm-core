import { ApiProperty } from '@nestjs/swagger';

export class LastPayoutDto {
  @ApiProperty({ format: 'date' })
  from: string;

  @ApiProperty({ format: 'date', description: 'Included' })
  to: string;

  @ApiProperty({ example: '640,00 BYN' })
  total: string;
}
