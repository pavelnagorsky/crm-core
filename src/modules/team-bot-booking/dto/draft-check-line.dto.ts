import { ApiProperty } from '@nestjs/swagger';

export class DraftCheckLineDto {
  @ApiProperty()
  title: string;

  @ApiProperty()
  staff: string;

  @ApiProperty({ example: '45,00 BYN' })
  price: string;
}
