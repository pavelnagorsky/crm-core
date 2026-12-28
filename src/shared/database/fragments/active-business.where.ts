import { Prisma } from '@prisma/client';

export const ACTIVE_BRAND_WHERE = {
  deletedAt: null,
} satisfies Prisma.BrandWhereInput;

export const ACTIVE_LOCATION_WHERE = {
  deletedAt: null,
  brand: ACTIVE_BRAND_WHERE,
} satisfies Prisma.LocationWhereInput;

/**
 * A brand background jobs may work on: not one whose history is being filled (`history-import`). They would complete
 * a visit before its no-show arrives, or burn bonuses of the whole period on the day of the import.
 */
export const AUTOMATIC_BRAND_WHERE = {
  ...ACTIVE_BRAND_WHERE,
  OR: [
    { historyImport: { is: null } },
    { historyImport: { closedAt: { not: null } } },
  ],
} satisfies Prisma.BrandWhereInput;

export const AUTOMATIC_LOCATION_WHERE = {
  deletedAt: null,
  brand: AUTOMATIC_BRAND_WHERE,
} satisfies Prisma.LocationWhereInput;

export function automaticProcessingLocationWhere(
  occurredAt: Date,
): Prisma.LocationWhereInput {
  return {
    ...AUTOMATIC_LOCATION_WHERE,
    AND: [
      { OR: [{ restoredAt: null }, { restoredAt: { lt: occurredAt } }] },
      {
        OR: [
          { brand: { restoredAt: null } },
          { brand: { restoredAt: { lt: occurredAt } } },
        ],
      },
    ],
  };
}
