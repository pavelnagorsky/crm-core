import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyEntryKind, PaymentMethod } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyEntryView } from '../interfaces/loyalty-entry-view.interface.js';
import { CertificateLocationRefDto } from './certificate-location-ref.dto.js';

class EntryBookingDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: Date;

  @ApiProperty({ type: String, isArray: true })
  serviceTitles: string[];
}

class EntryClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;
}

/** A line of the balance journal of a certificate. */
export class LoyaltyEntryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: LoyaltyEntryKind, enumName: 'LoyaltyEntryKind' })
  kind: LoyaltyEntryKind;

  @ApiProperty({ type: String, example: '-15.00', description: 'Signed.' })
  amount: string;

  @ApiProperty({ type: String, example: '35.00' })
  balanceAfter: string;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({ type: String, description: '«Автоматически» for the expiry job.' })
  createdByName: string;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;

  @ApiProperty({ type: () => CertificateLocationRefDto, nullable: true })
  location: CertificateLocationRefDto | null;

  @ApiProperty({ type: () => EntryBookingDto, nullable: true })
  booking: EntryBookingDto | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  orderId: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'EXTEND.' })
  validUntilFrom: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'EXTEND.' })
  validUntilTo: string | null;

  @ApiProperty({
    enum: PaymentMethod,
    enumName: 'PaymentMethod',
    isArray: true,
    nullable: true,
    description: 'ISSUE: how the sale was paid; null for the other kinds.',
  })
  paymentMethods: PaymentMethod[] | null;

  @ApiProperty({
    type: () => EntryClientDto,
    nullable: true,
    description: 'CLIENT_LINKED: the new client, null when the link was removed; REDEEM: the client of the order.',
  })
  client: EntryClientDto | null;

  static fromView(this: void, view: LoyaltyEntryView): LoyaltyEntryDto {
    const { row } = view;
    return {
      id: row.id,
      kind: row.kind,
      amount: MoneyUtils.format(row.amount),
      balanceAfter: MoneyUtils.format(row.balanceAfter),
      occurredAt: row.occurredAt,
      createdByName: row.createdByName,
      reason: row.reason,
      location: row.location
        ? { id: row.location.id, name: row.location.name }
        : null,
      booking: row.booking
        ? {
            id: row.booking.id,
            startAt: row.booking.startAt,
            serviceTitles: row.booking.items.map((item) => item.serviceTitle),
          }
        : null,
      orderId: row.orderId,
      validUntilFrom: row.validUntilFrom
        ? TimeUtils.dateOnlyStr(row.validUntilFrom)
        : null,
      validUntilTo: row.validUntilTo
        ? TimeUtils.dateOnlyStr(row.validUntilTo)
        : null,
      paymentMethods: view.paymentMethods,
      client: row.client
        ? {
            id: row.client.id,
            firstName: row.client.firstName,
            lastName: row.client.lastName,
          }
        : null,
    };
  }
}
