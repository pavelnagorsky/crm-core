import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { InventoryCountsView } from '../interfaces/inventory-counts-view.interface.js';

export class InventoryCountsResponseDto {
  @ApiProperty({ type: Number })
  totalCount: number;

  @ApiProperty({ type: Number })
  lowStockCount: number;

  @ApiProperty({ type: Number })
  outOfStockCount: number;

  @ApiPrice()
  stockValue: string;

  @ApiProperty({
    type: Number,
    description: 'Stock on hand with no sales and no write-offs for 90 days.',
  })
  deadStockCount: number;

  static fromEntity(entity: InventoryCountsView): InventoryCountsResponseDto {
    return Object.assign(new InventoryCountsResponseDto(), entity, {
      stockValue: MoneyUtils.format(entity.stockValue),
    });
  }
}
