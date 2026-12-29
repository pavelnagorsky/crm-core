import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';
import { quantityText } from '../../../shared/quantity/quantity-text.js';
import { InventoryBalanceView } from '../../inventory/interfaces/inventory-balance-view.interface.js';

export class LowProductDto {
  @ApiProperty({ example: 'Гель-лак красный' })
  name: string;

  @ApiProperty({ example: '1,5 шт' })
  left: string;

  @ApiProperty({ example: '5 шт' })
  minimum: string;

  @ApiProperty({ description: 'Nothing is left' })
  isOut: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'How long it lasts at the use of the last 30 days',
  })
  daysLeft: number | null;

  static from(
    {
      name,
      unit,
      quantityOnHand,
      reorderLevel,
      ...product
    }: InventoryBalanceView,
    units: Record<ProductUnit, { short: string }>,
  ): LowProductDto {
    const amount = (value: InventoryBalanceView['quantityOnHand']) =>
      `${quantityText(value.toString())} ${units[unit].short}`;
    return {
      name,
      left: amount(quantityOnHand),
      minimum: amount(reorderLevel),
      isOut: product.outOfStock,
      daysLeft: product.daysLeft,
    };
  }
}
