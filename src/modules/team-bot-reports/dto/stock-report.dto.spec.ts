import { Prisma, ProductUnit } from '@prisma/client';
import { InventoryBalanceView } from '../../inventory/interfaces/inventory-balance-view.interface.js';
import { LowProductDto } from './low-product.dto.js';

it('says how much is left in the unit of the product', () => {
  const product = {
    name: 'Краска',
    unit: ProductUnit.MILLILITER,
    quantityOnHand: new Prisma.Decimal('120.500'),
    reorderLevel: new Prisma.Decimal('200.000'),
    outOfStock: false,
    daysLeft: 3,
  } as InventoryBalanceView;
  const units = { [ProductUnit.MILLILITER]: { short: 'мл' } } as Record<
    ProductUnit,
    { short: string }
  >;
  expect(LowProductDto.from(product, units)).toEqual({
    name: 'Краска',
    left: '120,5 мл',
    minimum: '200 мл',
    isOut: false,
    daysLeft: 3,
  });
});
