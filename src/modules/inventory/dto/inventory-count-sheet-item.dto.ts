import { ApiProperty } from '@nestjs/swagger';
import { ApiUnitCost } from '../../../shared/decorators/api-unit-cost.decorator.js';
import { UnitCostUtils } from '../../../shared/money/unit-cost.utils.js';
import { QuantityUtils } from '../../../shared/quantity/quantity.utils.js';
import { ProductUnit } from '../../products/enums/product-unit.enum.js';
import { InventoryCountSheetItem } from '../interfaces/inventory-count-sheet-item.interface.js';

export class InventoryCountSheetItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  productId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  productLocationId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  sku: string | null;

  @ApiProperty({ type: String, nullable: true })
  barcode: string | null;

  @ApiProperty({ enum: ProductUnit, enumName: 'ProductUnit' })
  unit: ProductUnit;

  @ApiProperty({ type: String, format: 'decimal' })
  quantityOnHand: string;

  @ApiUnitCost()
  averageUnitCost: string;

  @ApiProperty({ type: String, format: 'decimal' })
  reorderLevel: string;

  @ApiProperty({
    type: String,
    format: 'decimal',
    description: 'What is short of the minimum stock, never below 0.',
  })
  missingQuantity: string;

  static fromEntity(entity: InventoryCountSheetItem): InventoryCountSheetItemDto {
    return Object.assign(new InventoryCountSheetItemDto(), entity, {
      quantityOnHand: QuantityUtils.format(entity.quantityOnHand),
      averageUnitCost: UnitCostUtils.format(entity.averageUnitCost),
      reorderLevel: QuantityUtils.format(entity.reorderLevel),
      missingQuantity: QuantityUtils.format(entity.missingQuantity),
    });
  }
}
