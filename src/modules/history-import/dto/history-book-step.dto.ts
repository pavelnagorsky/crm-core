import { ApiProperty, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { ManualCreateBookingDto } from '../../bookings/dto/manual-create-booking.dto.js';
import { HistoryOnlineSourceDto } from './history-online-source.dto.js';

/** A visit booked: the client by phone (a new one is made), the services, the master and the time. */
export class HistoryBookStepDto extends PickType(ManualCreateBookingDto, [
  'serviceIds',
  'bundleId',
  'staffId',
  'startAt',
  'firstName',
  'lastName',
  'phone',
  'notes',
  'promoCode',
  'trafficSource',
  'trafficSourceDetail',
] as const) {
  @ApiProperty({
    type: () => HistoryOnlineSourceDto,
    required: false,
    description: 'Booked online by the client; missing - in the cabinet by the owner.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => HistoryOnlineSourceDto)
  online?: HistoryOnlineSourceDto;
}
