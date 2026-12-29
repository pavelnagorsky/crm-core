import { Injectable } from '@nestjs/common';
import { DurationMode } from '@prisma/client';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { BotGuest } from '../interfaces/bot-guest.interface.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { BotPerformers } from './bot-performers.service.js';

/** «Повторить прошлую запись»: the same services with the same master, any time. */
@Injectable()
export class LastVisits {
  constructor(
    private readonly visits: ClientVisitsReadService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly performers: BotPerformers,
  ) {}

  /** Null: a person new to the salon, or a service is gone. */
  async requestOf(
    { phone, client, visits: { brandId, clientId } }: BotGuest,
    place: BotPlace,
    source: VisitRequest['source'],
  ): Promise<VisitRequest | null> {
    // By the card only: a booking opened by a link is not a proof of who they are.
    if (!phone || !client) return null;
    const [last, { services, bundles }] = await Promise.all([
      this.visits.lastCompleted({ brandId, clientId }, place.id),
      this.catalog.loadForBooking(place.id),
    ]);
    if (!last) return null;
    const bundle = bundles.find(({ id }) => id === last.bundleId);
    const ids = [...new Set(last.items.map(({ serviceId }) => serviceId))];
    const same = ids.flatMap(
      (id) => services.find((service) => service.id === id) ?? [],
    );
    if (!bundle && (!same.length || same.length < ids.length)) return null;
    return {
      serviceIds: bundle ? [] : same.map(({ id }) => id),
      bundleId: bundle?.id ?? null,
      durations: bundle
        ? []
        : same
            .filter(({ durationMode }) => durationMode === DurationMode.RANGE)
            .map(({ id }) => ({
              serviceId: id,
              minutes: last.items.find(({ serviceId }) => serviceId === id)!
                .serviceDuration,
            })),
      staffId: await this.staffOf(last.items, place),
      preferredStaffIds: [],
      sessionId: null,
      startAt: null,
      promoCode: null,
      certificateCode: null,
      withoutAbonement: false,
      forWhom: null,
      firstName: null,
      source,
    };
  }

  /** One for the whole visit, when a guest may ask for them. */
  private async staffOf(
    items: readonly { staffId: string }[],
    place: BotPlace,
  ): Promise<string | null> {
    const [staffId, ...others] = new Set(items.map(({ staffId }) => staffId));
    if (others.length) return null;
    return (await this.performers.find(place, staffId))?.id ?? null;
  }
}
