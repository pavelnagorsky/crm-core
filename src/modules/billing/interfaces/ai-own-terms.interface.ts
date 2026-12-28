import { Prisma } from '@prisma/client';

/** Terms of the AI agreed for one business. */
export interface AiOwnTerms {
  /** Dialogues a month and their price; null: the packs everybody has. */
  pack: { dialogs: number; price: Prisma.Decimal } | null;
  enabled: boolean;
  reason: string;
}
