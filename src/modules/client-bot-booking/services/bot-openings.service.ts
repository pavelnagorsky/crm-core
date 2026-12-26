import { Injectable } from '@nestjs/common';
import { BookingPublishBlocker } from '../../booking-channels/enums/booking-publish-blocker.enum.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { LocationOpennessService } from '../../booking-channels/services/location-openness.service.js';
import { ClientBotMissing } from '../../client-bot/enums/client-bot-missing.enum.js';
import { ClientBotOpenings } from '../../client-bot/interfaces/client-bot-openings.interface.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { BotPlaces } from './bot-places.service.js';

/** What `client-bot` asks about online booking: one location ready to be booked is enough to open the bot. */
@Injectable()
export class BotOpenings implements ClientBotOpenings {
  constructor(
    private readonly places: BotPlaces,
    private readonly settings: ClientBotSettingsService,
    private readonly openness: LocationOpennessService,
    private readonly links: BookingPageLinksService,
    registry: ClientBotRegistry,
  ) {
    registry.setOpenings(this);
  }

  async missing(brandId: string): Promise<ClientBotMissing[]> {
    const ids = await this.settings.openLocationIds(brandId);
    const [blockers, links] = await Promise.all([
      this.openness.publishBlockers(ids),
      this.links.pathsByLocation(ids),
    ]);
    const lacks = ids.map((id) => {
      const blocker = blockers.get(id);
      return [
        ...(blocker === BookingPublishBlocker.NO_SERVICES
          ? [ClientBotMissing.SERVICES]
          : []),
        ...(blocker === BookingPublishBlocker.NO_SCHEDULE
          ? [ClientBotMissing.SCHEDULE]
          : []),
        // A location closed for guests has no page to show either.
        ...(blocker === BookingPublishBlocker.CLOSED || !links.has(id)
          ? [ClientBotMissing.BOOKING_PAGE]
          : []),
      ];
    });
    // The closest to being ready says what is left.
    lacks.sort((a, b) => a.length - b.length);
    return lacks[0] ?? [ClientBotMissing.BOOKING_PAGE];
  }

  async pageUrl(brandId: string): Promise<string | null> {
    return (await this.places.open(brandId))[0]?.pageUrl ?? null;
  }
}
