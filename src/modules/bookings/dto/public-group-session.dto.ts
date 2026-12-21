import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PublicGroupSession } from '../interfaces/public-group-session.interface.js';

export class PublicGroupSessionDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'Book it with groupSessionId',
  })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({
    type: String,
    description:
      'Who leads the session. The staff list of booking-setup may lack a person hidden from online booking, so the name comes here',
  })
  staffName: string;

  @ApiProperty({
    type: String,
    example: '19:00',
    description: 'Start, HH:mm in the location timezone',
  })
  time: string;

  @ApiProperty({
    type: String,
    example: '20:00',
    description: 'End, HH:mm in the location timezone',
  })
  endTime: string;

  @ApiPrice({
    description:
      'Price of one seat, surcharges and promotions included. In public/bookings/me/group-sessions: what the whole booking would cost in this session; send it as expectedTotal of the move',
  })
  price: string;

  @ApiPrice({
    required: false,
    description:
      'Old price: only when a promotion shown to clients lowers this session. Missing otherwise',
  })
  listPrice?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'The promotion that lowers this session (with listPrice)',
  })
  promotionId?: string;

  @ApiProperty({
    type: Number,
    description: 'Seats a guest can take now; 0 - the session is full',
  })
  seatsLeft: number;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'A full session takes guests into its waitlist until then: a guest is booked by itself when a seat frees up before this moment. Null when it has seats or its waitlist is closed',
  })
  waitlistUntil: Date | null;

  static fromResult(session: PublicGroupSession): PublicGroupSessionDto {
    const { price, listPrice, promotionId, ...rest } = session;
    return {
      ...rest,
      price: MoneyUtils.format(price),
      ...(listPrice && { listPrice: MoneyUtils.format(listPrice) }),
      ...(promotionId && { promotionId }),
    };
  }
}
