import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';
import { StaffNotificationProductDto } from './staff-notification-product.dto.js';

/** LOW_STOCK: products of one stock operation fell to or below their minimum. */
export class StaffNotificationLowStockDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.LOW_STOCK] })
  kind: typeof StaffNotificationKind.LOW_STOCK;

  @ApiProperty({
    type: () => StaffNotificationProductDto,
    isArray: true,
    description: 'Every product of the operation, by name',
  })
  products: StaffNotificationProductDto[];
}
