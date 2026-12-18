import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import { PriceLayerRole } from './enums/price-layer-role.enum.js';
import { isDiscountLayer, priceLayerRole } from './price-layer-role.js';

describe('priceLayerRole', () => {
  it('guests build the list price, only promotions and the client discount are discounts', () => {
    expect(priceLayerRole(PriceAdjustmentKind.PEOPLE)).toBe(
      PriceLayerRole.LIST,
    );
    expect(priceLayerRole('ABONEMENT')).toBe(PriceLayerRole.ABONEMENT);
    expect(
      Object.values(PriceAdjustmentKind).filter((kind) =>
        isDiscountLayer(kind),
      ),
    ).toEqual([
      PriceAdjustmentKind.PROMOTION,
      PriceAdjustmentKind.CLIENT_DISCOUNT,
    ]);
  });
});
