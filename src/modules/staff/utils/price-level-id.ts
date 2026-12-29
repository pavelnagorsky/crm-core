import { HttpStatus } from '@nestjs/common';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/**
 * Level id to store: undefined keeps the current one, null and the default level store null.
 * Reads PriceLevel directly: pricing imports staff, so a facade call would create a cycle.
 */
export async function resolvePriceLevelId(
  locationId: string,
  priceLevelId: string | null | undefined,
): Promise<string | null | undefined> {
  const tx = requireTransaction();
  if (priceLevelId == null) return priceLevelId;
  const level = await tx.priceLevel.findFirst({
    where: { id: priceLevelId, locationId },
    select: { id: true, isDefault: true },
  });
  if (!level)
    throw new AppException(
      ErrorCode.PRICE_LEVEL_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  return level.isDefault ? null : level.id;
}
