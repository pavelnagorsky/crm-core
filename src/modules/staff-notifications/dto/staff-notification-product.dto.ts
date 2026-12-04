import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';

export class StaffNotificationProductDto {
  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ enum: ProductUnit, enumName: 'ProductUnit' })
  unit: ProductUnit;

  @ApiProperty({
    type: String,
    example: '2.000',
    description: 'Stock after the operation',
  })
  quantityOnHand: string;

  @ApiProperty({ type: String, example: '5.000', description: 'The minimum' })
  reorderLevel: string;
}
