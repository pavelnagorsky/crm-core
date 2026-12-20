import { Injectable } from '@nestjs/common';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { LocationService } from '../../location/services/location.service.js';
import { LineDiscountChoice } from '../../pricing/engine/interfaces/line-discount-choice.interface.js';
import { QuoteLineRequest } from '../../pricing/engine/interfaces/quote-line-request.interface.js';
import { PricingMode } from '../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../pricing/enums/quote-subject-kind.enum.js';
import { PricingFacade } from '../../pricing/pricing.facade.js';
import { BookingMoveTarget } from '../interfaces/booking-move-target.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { PublicVisitPrice } from '../interfaces/public-visit-price.interface.js';
import {
  promotionChannelOf,
  repeatedDiscountChoice,
} from '../rules/booking-discount-choice.rules.js';
import { byItemOrder } from '../rules/booking-item-order.rules.js';
import { servicesTotal } from '../rules/booking-services-total.rules.js';
import { visitTimeAt } from '../rules/booking-visit-time.rules.js';
import { lineSpan } from '../rules/line-span.rules.js';
import { publicVisitPrice } from '../rules/public-visit-price.rules.js';

/**
 * What a booking would cost where the guest moves it (docs/pricing-stage5-api.md): its services,
 * staff and custom prices, its client, promo code and channel (MANUAL is ADMIN), the stored
 * discount picks, promotions by the day it was booked, the lead time from now and the limits
 * without this booking. One read for any number of targets.
 */
@Injectable()
export class BookingMovePricing {
  constructor(
    private readonly pricing: PricingFacade,
    private readonly locations: LocationService,
  ) {}

  async open(
    booking: BookingWithItems,
  ): Promise<(target: BookingMoveTarget) => PublicVisitPrice> {
    const items = [...booking.items].sort(byItemOrder);
    const choice: Record<number, LineDiscountChoice> = {};
    items.forEach((item, index) => {
      const stored = repeatedDiscountChoice(item);
      if (stored) choice[index] = stored;
    });
    // The per-client limit window is counted around the current start; the move re-checks it.
    const pricing = this.pricing.open(booking.locationId, PricingMode.PREVIEW, {
      kind: QuoteSubjectKind.VISIT,
      channel: promotionChannelOf(booking.channel),
      visitStartAt: booking.startAt,
      clientId: booking.clientId,
      promoCode: booking.promoCode,
      choice,
      bookingId: booking.id,
      bookedAt: booking.createdAt,
    });
    const [{ timezone }, book] = await Promise.all([
      this.locations.getBookingSettings(booking.locationId),
      pricing.book(),
    ]);
    const lines: QuoteLineRequest[] = items.map((item) => ({
      serviceId: item.serviceId,
      staffId: item.staffId,
      customPrice:
        item.customPrice === null ? null : MoneyUtils.toMinor(item.customPrice),
      people: item.people,
      ...(booking.bundleId !== null &&
        item.outsideBundle && { outsideBundle: true }),
      ...(!item.clientShare && { clientShare: false }),
    }));
    // A service deactivated or a bundle edited since booking: the move keeps the prices.
    if (
      !this.pricing.canPrice(
        book,
        booking.bundleId,
        lines
          .filter((line) => !line.outsideBundle)
          .map((line) => line.serviceId),
        lines
          .filter((line) => line.outsideBundle)
          .map((line) => line.serviceId),
      )
    ) {
      const price = servicesTotal(items);
      return () => ({
        price,
        listPrice: null,
        promotionId: null,
        hourPrice: null,
      });
    }
    const context = (await pricing.context())!;
    const visitStartMs = Math.min(
      ...items.map((item) => item.startAt.getTime()),
    );
    return ({ startAt, session }) => {
      const startMs = startAt.getTime();
      const delta = startMs - visitStartMs;
      return publicVisitPrice(
        book,
        booking.bundleId,
        lines.map((line, index) => {
          if (session)
            return {
              ...line,
              staffId: session.staffId,
              span: { startMs, endMs: session.endAt.getTime() },
            };
          // Every line moves with the visit start and keeps its length.
          const span = lineSpan(items[index]);
          return {
            ...line,
            span: { startMs: span.startMs + delta, endMs: span.endMs + delta },
          };
        }),
        visitTimeAt(startAt, timezone),
        { ...context, visitStartMs: startMs },
      );
    };
  }
}
