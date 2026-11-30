import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';
import { QuantityUtils } from '../../../../shared/quantity/quantity.utils.js';
import { ClientSaleItem } from '../../../orders/interfaces/client-sale-item.interface.js';

export class ClientSaleItemDto {
  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, format: 'decimal' })
  quantity: string;

  @ApiProperty({ type: String, format: 'decimal' })
  returnedQuantity: string;

  @ApiProperty({ enum: ProductUnit, enumName: 'ProductUnit', nullable: true })
  unit: ProductUnit | null;

  static fromItem(item: ClientSaleItem): ClientSaleItemDto {
    return Object.assign(new ClientSaleItemDto(), {
      title: item.title,
      quantity: QuantityUtils.format(item.quantity),
      returnedQuantity: QuantityUtils.format(item.returnedQuantity),
      unit: item.unit,
    });
  }
}
