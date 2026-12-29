import { ApiProperty } from '@nestjs/swagger';
import { TelegramCardBookingDto } from './telegram-card-booking.dto.js';
import { TelegramCardLocationDto } from './telegram-card-location.dto.js';

/** What the bot needs to act from a card (docs/telegram-bot-api.md, `CardDetails`). */
export class TelegramCardDetailsDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  brandId: string;

  @ApiProperty({
    type: () => TelegramCardLocationDto,
    nullable: true,
    description: 'Null: the card is about the whole business',
  })
  location: TelegramCardLocationDto | null;

  @ApiProperty({ type: String, nullable: true })
  url: string | null;

  @ApiProperty({
    type: () => TelegramCardBookingDto,
    nullable: true,
    description:
      'Null: the card is not about a booking, the booking is deleted or the person does not see it any more',
  })
  booking: TelegramCardBookingDto | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The master whose day the booking was opened from',
  })
  fromStaffId: string | null;
}
