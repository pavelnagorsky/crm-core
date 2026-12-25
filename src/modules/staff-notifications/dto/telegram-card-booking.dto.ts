import { ApiProperty } from '@nestjs/swagger';
import type { StaffBookingCardAction } from '../interfaces/staff-booking-card-action.type.js';
import { TelegramCardPerformerDto } from './telegram-card-performer.dto.js';
import { TelegramCardStaffDto } from './telegram-card-staff.dto.js';

const ACTIONS: StaffBookingCardAction[] = ['confirm', 'move', 'cancel'];

export class TelegramCardBookingDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number })
  version: number;

  @ApiProperty({ type: String, example: 'Анна К.' })
  client: string;

  @ApiProperty({ type: String, example: 'Маникюр с покрытием, 1 ч 30 мин' })
  service: string;

  @ApiProperty({ type: String, example: '2026-12-05' })
  day: string;

  @ApiProperty({ type: String, example: '14:00' })
  time: string;

  @ApiProperty({ type: String, example: '15:30' })
  endTime: string;

  @ApiProperty({
    type: () => TelegramCardPerformerDto,
    nullable: true,
    description: 'Null: several people or places do the visit',
  })
  staff: TelegramCardPerformerDto | null;

  @ApiProperty({
    type: () => TelegramCardStaffDto,
    isArray: true,
    description:
      'Everyone PUT bookings/:id accepts as staffId of this visit; `staff` is not there when they stopped doing the service. Empty when it cannot be moved from the bot',
  })
  moveTo: TelegramCardStaffDto[];

  @ApiProperty({
    enum: ACTIONS,
    enumName: 'TelegramCardBookingAction',
    isArray: true,
    description: 'What the person may do now',
  })
  actions: StaffBookingCardAction[];
}
