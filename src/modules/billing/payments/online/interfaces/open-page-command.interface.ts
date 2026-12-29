import { Prisma } from '@prisma/client';

export interface OpenPageCommand {
  /** Ours, a uuid: the provider returns it with every answer. */
  operationId: string;
  amount: Prisma.Decimal;
  currency: string;
  description: string;
  expiresAt: Date;
  /** Where the payer comes back, whatever happened. */
  returnUrl: string;
  /** Where the provider reports the result. */
  notifyUrl: string;
  /** Where a provider that can asks us right before it takes the money. */
  preAuthorizeUrl: string;
  payerEmail: string | null;
  /** The payer agreed to later charges. */
  saveCard: boolean;
}
