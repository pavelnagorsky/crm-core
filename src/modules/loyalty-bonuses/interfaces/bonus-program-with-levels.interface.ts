import { Prisma } from '@prisma/client';

/** A saved program with its levels by ascending threshold. */
export type BonusProgramWithLevels = Prisma.LoyaltyBonusProgramGetPayload<{
  include: { levels: true };
}>;
