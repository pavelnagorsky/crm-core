import { AiFeature, Prisma } from '@prisma/client';

/** What one answer cost, whatever feature gave it. */
export interface AiSpent {
  inputTokens: number;
  outputTokens: number;
  /** US dollars, as the provider tells. */
  cost: number;
}

export interface AiSpending {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** US dollars. */
  cost: Prisma.Decimal;
}

export interface BrandAiSpending extends AiSpending {
  brandId: string;
  brandName: string;
  feature: AiFeature;
}
