import { ApiProperty } from '@nestjs/swagger';
import {
  LoyaltyAccountType,
  LoyaltyEntryKind,
  PaymentMethod,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyEntryView } from '../interfaces/loyalty-entry-view.interface.js';
import { CertificateLocationRefDto } from './certificate-location-ref.dto.js';
import { EntryBookingDto } from './entry-booking.dto.js';
import { EntryClientDto } from './entry-client.dto.js';
import { EntryCounterDto } from './entry-counter.dto.js';
import { EntryFreezeDto } from './entry-freeze.dto.js';

/** A line of the journal of a certificate or an abonement. */
export class LoyaltyEntryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: LoyaltyEntryKind, enumName: 'LoyaltyEntryKind' })
  kind: LoyaltyEntryKind;

  @ApiProperty({
    type: String,
    example: '-15.00',
    description: 'Signed. A certificate: money; an abonement: visits (see `visits`).',
  })
  amount: string;

  @ApiProperty({ type: String, example: '35.00' })
  balanceAfter: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'An abonement: the visits of the line, signed (= amount); null for a certificate.',
  })
  visits: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '-45.00',
    description: 'An abonement: the money of the line, signed (ISSUE: the price); null for a certificate.',
  })
  value: string | null;

  @ApiProperty({
    type: () => EntryCounterDto,
    nullable: true,
    description: 'An abonement: the counter of VISIT, VISIT_REVERSAL, WRITE_OFF, EXPIRE, VOID, EXTEND.',
  })
  counter: EntryCounterDto | null;

  @ApiProperty({ type: () => EntryFreezeDto, nullable: true, description: 'FREEZE.' })
  freeze: EntryFreezeDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({ type: String, description: '"Automatically" in Russian for the expiry job.' })
  createdByName: string;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;

  @ApiProperty({ type: () => CertificateLocationRefDto, nullable: true })
  location: CertificateLocationRefDto | null;

  @ApiProperty({ type: () => EntryBookingDto, nullable: true })
  booking: EntryBookingDto | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  orderId: string | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'EXTEND, START, FREEZE: the last day before.',
  })
  validUntilFrom: string | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'EXTEND, START, FREEZE: the last day after.',
  })
  validUntilTo: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '45.00',
    description: 'VOID: money given back to the buyer; null without a refund.',
  })
  refundAmount: string | null;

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
    description:
      'CLIENT_LINKED: the new client, null when the link was removed; REDEEM: the client of the order.',
  })
  client: EntryClientDto | null;

  static fromView(this: void, view: LoyaltyEntryView): LoyaltyEntryDto {
    const { row } = view;
    const abonement = row.account.type === LoyaltyAccountType.ABONEMENT;
    const firstItem = row.booking?.items[0] ?? null;
    return {
      id: row.id,
      kind: row.kind,
      amount: MoneyUtils.format(row.amount),
      balanceAfter: MoneyUtils.format(row.balanceAfter),
      visits: abonement ? row.amount.toNumber() : null,
      value: abonement && row.value ? MoneyUtils.format(row.value) : null,
      counter: row.counter
        ? { id: row.counter.id, title: row.counter.title }
        : null,
      freeze: row.freeze
        ? {
            startDate: TimeUtils.dateOnlyStr(row.freeze.startDate),
            endDate: TimeUtils.dateOnlyStr(row.freeze.endDate),
            days: row.freeze.days,
          }
        : null,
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
            status: row.booking.status,
            serviceTitles: row.booking.items.map((item) => item.serviceTitle),
            staffName:
              row.bookingItem?.staffName ?? firstItem?.staffName ?? null,
          }
        : null,
      orderId: row.orderId,
      validUntilFrom: row.validUntilFrom
        ? TimeUtils.dateOnlyStr(row.validUntilFrom)
        : null,
      validUntilTo: row.validUntilTo
        ? TimeUtils.dateOnlyStr(row.validUntilTo)
        : null,
      refundAmount: row.refundAmount
        ? MoneyUtils.format(row.refundAmount)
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
