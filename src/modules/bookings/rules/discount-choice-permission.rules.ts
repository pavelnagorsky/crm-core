import { Claim } from '../../access/enums/claim.enum.js';
import { assertPermission } from '../../access/utils/assert-permission.js';
import { Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { DiscountChoiceMode } from '../../pricing/engine/enums/discount-choice-mode.enum.js';
import { PromotionChoiceDto } from '../../pricing/dto/promotion-choice.dto.js';

/** Picking a discount other than the best one (NONE, RULE, CLIENT_DISCOUNT) overrides the price. */
export function assertDiscountChoicePermission(
  token: TokenPayloadDto | undefined,
  locationId: string,
  promotions: readonly (PromotionChoiceDto | undefined)[],
): void {
  if (
    promotions.some(
      (promotion) =>
        promotion !== undefined && promotion.mode !== DiscountChoiceMode.AUTO,
    )
  )
    assertPermission(token, Write(Claim.SALE_PRICE_OVERRIDE), locationId);
}
