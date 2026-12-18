import { assertNever } from '../../../shared/utils/assert-never.js';
import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import { PriceLayerRole } from './enums/price-layer-role.enum.js';

/**
 * The role of a layer kind, for the engine enum and the Prisma one alike. Every reader that
 * branches on kinds goes through here or its own exhaustive switch, so a new kind fails to compile.
 */
export function priceLayerRole(
  kind: PriceAdjustmentKind | `${PriceAdjustmentKind}`,
): PriceLayerRole {
  const value: `${PriceAdjustmentKind}` = kind;
  switch (value) {
    case 'LEVEL':
    case 'STAFF':
    case 'PEOPLE':
    case 'SURCHARGE':
    case 'ROUNDING':
      return PriceLayerRole.LIST;
    case 'PROMOTION':
    case 'CLIENT_DISCOUNT':
      return PriceLayerRole.DISCOUNT;
    case 'ABONEMENT':
      return PriceLayerRole.ABONEMENT;
    default:
      return assertNever(value);
  }
}

/** A promotion or the client discount. */
export function isDiscountLayer(
  kind: PriceAdjustmentKind | `${PriceAdjustmentKind}`,
): boolean {
  return priceLayerRole(kind) === PriceLayerRole.DISCOUNT;
}
