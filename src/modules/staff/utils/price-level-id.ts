import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/**
 * Level id to store: undefined keeps the current one, null and the default level store null.
 * Reads PriceLevel directly: pricing imports staff, so a facade call would create a cycle.
 */
export async function resolvePriceLevelId(
  locationId: string,
  priceLevelId: string | null | undefined,
  tx: Prisma.TransactionClient,
): Promise<string | null | undefined> {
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
