import { ApiProperty } from '@nestjs/swagger';
import { AbonementUnusableReason } from '../../pricing/engine/enums/abonement-unusable-reason.enum.js';
import { AbonementOption } from '../../pricing/engine/interfaces/abonement-option.interface.js';

/** An abonement of the client with the service of the line, for the choice menu. */
export class BookingAbonementOptionDto {
  @ApiProperty({ type: String, format: 'uuid' })
  accountId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    type: Number,
    description: 'Free visits of the counter before this line',
  })
  remaining: number;

  @ApiProperty({ type: Number })
  total: number;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  validUntil: string | null;

  @ApiProperty({ type: Boolean })
  usable: boolean;

  @ApiProperty({
    enum: [
      AbonementUnusableReason.NO_FREE_VISITS,
      AbonementUnusableReason.NOT_CLIENT_SHARE,
      AbonementUnusableReason.LEVEL,
      AbonementUnusableReason.FROZEN,
      AbonementUnusableReason.ENDS_BEFORE,
    ],
    enumName: 'AbonementOptionReason',
    nullable: true,
    description:
      'Why it does not fit: NO_FREE_VISITS - every visit left is held by bookings, NOT_CLIENT_SHARE - a guest line of a company booking, LEVEL - the abonement is for another staff level, FROZEN - the abonement is frozen on that day, ENDS_BEFORE - the visit is after its last day',
  })
  reason: AbonementUnusableReason | null;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'LEVEL: the abonement levels in this location',
  })
  levelNames: string[];

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'FROZEN: the last day of the freeze',
  })
  frozenUntil: string | null;

  static fromOption(option: AbonementOption): BookingAbonementOptionDto {
    return Object.assign(new BookingAbonementOptionDto(), option);
  }
}
