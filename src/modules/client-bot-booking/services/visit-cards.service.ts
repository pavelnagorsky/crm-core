import { Injectable } from '@nestjs/common';
import { Client } from '@prisma/client';
import { BookingCreateDraft } from '../../bookings/interfaces/booking-create-draft.interface.js';
import { clientVisitEnd } from '../../bookings/rules/client-visit-time.rules.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PromoCodeStatus } from '../../pricing/engine/enums/promo-code-status.enum.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { VisitCard } from '../interfaces/visit-card.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { withShownNames } from '../rules/performer-words.js';
import { totalBeforeDiscounts } from '../rules/visit-booking-request.js';
import { BotServices } from './bot-services.service.js';

/** «Проверьте запись»: what the person agrees to, from the booking that would be written now. */
@Injectable()
export class VisitCards {
  constructor(
    private readonly services: BotServices,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  async make(
    draftId: string,
    place: BotPlace,
    visit: VisitRequest,
    draft: BookingCreateDraft,
    who: {
      firstName: string;
      phone: string;
      client: Client | null;
      oldTotal: string | null;
    },
  ): Promise<VisitCard> {
    const hourly = await this.services.hourlyIds(place.id);
    const promo = draft.promoCode?.status;
    return {
      draftId,
      startAt: draft.startAt,
      endAt: clientVisitEnd(draft),
      timezone: place.timezone,
      terms: place.terms,
      items: withShownNames(place, draft.items).map((item) => ({
        ...item,
        hourly: hourly.has(item.serviceId),
      })),
      address: [place.name, place.address].filter(Boolean).join(', '),
      total: draft.total,
      listTotal: totalBeforeDiscounts(draft.items),
      currency: place.currency,
      promoCode:
        promo === PromoCodeStatus.APPLIED ? draft.promoCode!.code : null,
      // With a bigger discount instead of the code there is nothing to complain about.
      refusedPromoCode:
        promo === PromoCodeStatus.NOT_FOUND ||
        promo === PromoCodeStatus.NOT_APPLICABLE
          ? draft.promoCode!.code
          : null,
      withCertificate: visit.certificateCode !== null,
      abonement: await this.abonementOf(place.brandId, draft),
      canSkipAbonement: visit.bundleId === null,
      name: who.firstName,
      phone: who.phone,
      forWhom: visit.forWhom,
      isNew: !who.client,
      oldTotal: who.oldTotal,
    };
  }

  /** The visits left are those nobody holds, less the ones of this booking. */
  private async abonementOf(
    brandId: string,
    { client, items }: BookingCreateDraft,
  ): Promise<VisitCard['abonement']> {
    const paid = items.filter(({ abonementCounterId }) => abonementCounterId);
    if (!client.id || !paid.length) return null;
    const [{ abonementAccountId, abonementCounterId }] = paid;
    const entry = (await this.loyalty.abonementsFor(brandId, client.id)).find(
      ({ accountId }) => accountId === abonementAccountId,
    );
    const counter = entry?.counters.find(
      ({ counterId }) => counterId === abonementCounterId,
    );
    if (!entry || !counter) return null;
    const used = paid.filter(
      (item) => item.abonementCounterId === abonementCounterId,
    ).length;
    return {
      name: entry.name,
      left: Math.max(0, counter.balance - counter.reserved - used),
    };
  }
}
