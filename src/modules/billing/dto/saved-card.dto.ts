import { ApiProperty } from '@nestjs/swagger';
import { SavedCard } from '@prisma/client';

/** The card that is charged by itself. */
export class SavedCardDto {
  @ApiProperty({ type: String, nullable: true, example: 'visa' })
  brand: string | null;

  @ApiProperty({ type: String, nullable: true, example: '4242' })
  last4: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 12 })
  expiresMonth: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 2028 })
  expiresYear: number | null;

  static of(card: SavedCard | null): SavedCardDto | null {
    return (
      card &&
      Object.assign(new SavedCardDto(), {
        brand: card.brand,
        last4: card.last4,
        expiresMonth: card.expiresMonth,
        expiresYear: card.expiresYear,
      })
    );
  }
}
