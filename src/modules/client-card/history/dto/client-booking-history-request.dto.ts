import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { ClientHistoryRequestDto } from './client-history-request.dto.js';

export class ClientBookingHistoryRequestDto extends ClientHistoryRequestDto {
  @ApiProperty({
    enum: BookingStatus,
    enumName: 'BookingStatus',
    required: false,
    description:
      'Only bookings in this status; the totals count completed ones',
  })
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;
}
