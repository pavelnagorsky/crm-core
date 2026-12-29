import { ApiProperty } from '@nestjs/swagger';

export class SellerDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  taxId: string;

  @ApiProperty()
  address: string;
}
