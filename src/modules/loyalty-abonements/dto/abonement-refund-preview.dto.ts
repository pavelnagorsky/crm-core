import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AbonementRefundPreview } from '../interfaces/abonement-refund-preview.interface.js';
import { ReleasedAbonementBookingDto } from './released-abonement-booking.dto.js';

/** What the «Вернуть абонемент» dialog offers. */
export class AbonementRefundPreviewDto {
  @ApiProperty({ type: String, example: '450.00', description: 'What the client paid.' })
  price: string;

  @ApiProperty({ type: Number, description: 'VISIT and WRITE_OFF net of reversals.' })
  usedVisits: number;

  @ApiProperty({ type: String, example: '135.00', description: 'price less the money of the used visits, not below 0.' })
  byAbonementPrice: string;

  @ApiProperty({
    type: String,
    example: '100.00',
    description: 'price less the regular prices (listPrice) of the used visits; manual write-offs at the visit price. Not below 0.',
  })
  byRegularPrice: string;

  @ApiProperty({ type: String, nullable: true, example: '50.00', description: 'The average regular price of a used visit; null without used visits.' })
  regularVisitPrice: string | null;

  @ApiProperty({ type: String, example: '450.00' })
  maxAmount: string;

  @ApiProperty({ type: Boolean, description: 'The sale location tracks payments: the refund needs a method when amount > 0.' })
  trackingEnabled: boolean;

  @ApiProperty({ type: () => ReleasedAbonementBookingDto, isArray: true })
  releasedBookings: ReleasedAbonementBookingDto[];

  static fromView(this: void, view: AbonementRefundPreview): AbonementRefundPreviewDto {
    return {
      price: MoneyUtils.format(view.price),
      usedVisits: view.usedVisits,
      byAbonementPrice: MoneyUtils.format(view.byAbonementPrice),
      byRegularPrice: MoneyUtils.format(view.byRegularPrice),
      regularVisitPrice: view.regularVisitPrice ? MoneyUtils.format(view.regularVisitPrice) : null,
      maxAmount: MoneyUtils.format(view.maxAmount),
      trackingEnabled: view.trackingEnabled,
      releasedBookings: view.releasedBookings.map((item) => ({ ...item })),
    };
  }
}
