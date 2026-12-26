import { AiPack, AiPackPrice } from '@prisma/client';

export interface AiPackWithPrices extends AiPack {
  prices: AiPackPrice[];
}
