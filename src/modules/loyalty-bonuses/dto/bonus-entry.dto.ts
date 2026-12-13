import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { LoyaltyEntryKind } from '../../loyalty/enums/loyalty-entry-kind.enum.js';
import { BonusEntryView } from '../interfaces/bonus-entry-view.interface.js';
import { BonusEntryPurchaseDto } from './bonus-entry-purchase.dto.js';
import { BonusLocationRefDto } from './bonus-location-ref.dto.js';
import { BonusReferredClientDto } from './bonus-referred-client.dto.js';

export class BonusEntryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: LoyaltyEntryKind, enumName: 'LoyaltyEntryKind' })
  kind: LoyaltyEntryKind;

  @ApiProperty({ type: Number, description: 'Signed whole bonuses.' })
  amount: number;

  @ApiProperty({ type: Number })
  balanceAfter: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'A take-off the balance could not cover: how much it had to take (signed).',
  })
  requestedAmount: number | null;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({ type: String })
  createdByName: string;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;

  @ApiProperty({ type: () => BonusLocationRefDto, nullable: true })
  location: BonusLocationRefDto | null;

  @ApiProperty({ type: () => BonusEntryPurchaseDto, nullable: true, description: 'EARN, WELCOME, REFERRAL.' })
  purchase: BonusEntryPurchaseDto | null;

  @ApiProperty({ type: () => BonusReferredClientDto, nullable: true, description: 'REFERRAL.' })
  referredClient: BonusReferredClientDto | null;

  static from({ row, titles }: BonusEntryView): BonusEntryDto {
    const { purchase } = row;
    return {
      id: row.id,
      kind: row.kind,
      amount: row.amount.toNumber(),
      balanceAfter: row.balanceAfter.toNumber(),
      requestedAmount: row.requestedAmount?.toNumber() ?? null,
      occurredAt: row.occurredAt,
      createdByName: row.createdByName,
      reason: row.reason,
      location: row.location,
      purchase: purchase
        ? {
            source: purchase.source,
            bookingId: purchase.bookingId,
            orderId: purchase.orderId,
            occurredAt: purchase.occurredAt,
            titles,
            spendAmount: MoneyUtils.format(purchase.spendAmount),
            levelName: purchase.levelName,
            servicesPercent: purchase.servicesPercent ? MoneyUtils.format(purchase.servicesPercent) : null,
            productsPercent: purchase.productsPercent ? MoneyUtils.format(purchase.productsPercent) : null,
          }
        : null,
      referredClient: row.referredClient,
    };
  }
}
