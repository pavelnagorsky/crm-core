import {
  Prisma,
  ProviderOperationKind,
  ProviderOperationState,
} from '@prisma/client';

/** A charge of a saved card whose end the provider has not told in a day, while we still ask about it. */
export const LOST_CHARGE_WHERE = {
  kind: ProviderOperationKind.CHARGE,
  state: ProviderOperationState.EXPIRED,
  nextCheckAt: { not: null },
} satisfies Prisma.ProviderOperationWhereInput;
