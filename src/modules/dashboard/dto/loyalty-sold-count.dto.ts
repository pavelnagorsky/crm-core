import { ApiProperty } from '@nestjs/swagger';

export class LoyaltySoldCountDto {
  @ApiProperty({ type: Number, example: 12 })
  certificates: number;

  @ApiProperty({ type: Number, example: 4 })
  abonements: number;
}
