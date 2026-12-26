import { ApiProperty } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AiPackOffer } from '../interfaces/ai-pack-offer.interface.js';

/** A pack the business may buy. */
export class AiPackOfferDto {
  @ApiProperty({ example: 150, description: 'Dialogues a month' })
  dialogs: number;

  @ApiProperty({ description: 'Agreed for this business' })
  isOwn: boolean;

  @ApiProperty({ type: String, nullable: true, example: 'BYN' })
  currency: string | null;

  @ApiPrice({
    nullable: true,
    description: 'A month; null: not sold by the month here',
  })
  monthAmount: string | null;

  @ApiPrice({
    nullable: true,
    description: 'A year; null: not sold by the year here',
  })
  yearAmount: string | null;

  static fromEntity(offer: AiPackOffer): AiPackOfferDto {
    return Object.assign(new AiPackOfferDto(), {
      dialogs: offer.dialogs,
      isOwn: offer.isOwn,
      currency: offer.currency,
      monthAmount: format(offer.month),
      yearAmount: format(offer.year),
    });
  }
}

function format(amount: Prisma.Decimal | null): string | null {
  return amount && MoneyUtils.format(amount);
}
