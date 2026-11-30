import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { ClientBookingHistoryRow } from '../../../bookings/interfaces/client-booking-history-row.interface.js';
import { ClientHistoryEntry } from '../interfaces/client-history-entry.interface.js';
import { ClientHistoryRowDto } from './client-history-row.dto.js';
import { ClientPaymentDto } from './client-payment.dto.js';

export class ClientBookingHistoryItemDto extends ClientHistoryRowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({ type: Date })
  endAt: Date;

  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  status: BookingStatus;

  @ApiProperty({ type: String, isArray: true })
  services: string[];

  @ApiProperty({ type: String, isArray: true })
  staff: string[];

  @ApiProperty({
    type: () => ClientPaymentDto,
    nullable: true,
    description: 'Completed visits only',
  })
  payment: ClientPaymentDto | null;

  @ApiPrice({ description: 'Services plus products sold in the visit' })
  amount: string;

  @ApiPrice({ description: 'Products sold in the visit, part of amount' })
  products: string;

  static fromEntry(
    entry: ClientHistoryEntry<ClientBookingHistoryRow>,
  ): ClientBookingHistoryItemDto {
    const { row } = entry;
    return Object.assign(new ClientBookingHistoryItemDto(), {
      ...ClientHistoryRowDto.place(entry),
      id: row.id,
      startAt: row.startAt,
      endAt: row.endAt,
      status: row.status,
      services: row.services,
      staff: row.staff,
      payment: row.payment ? ClientPaymentDto.fromSummary(row.payment) : null,
      amount: MoneyUtils.format(row.amount),
      products: MoneyUtils.format(row.products),
    });
  }
}
