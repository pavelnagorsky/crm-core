import { Injectable } from '@nestjs/common';
import { ClientBotLinks } from '../../client-bot/services/client-bot-links.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { BotPlaces } from './bot-places.service.js';

/** Ways to the bot from the booking page and the widget. */
@Injectable()
export class PublicBots {
  constructor(
    private readonly locations: LocationService,
    private readonly places: BotPlaces,
    private readonly links: ClientBotLinks,
  ) {}

  /** Null: the salon has no bot open to clients, or it does not book here. */
  async urlOf(locationId: string): Promise<string | null> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    // Cheap for the most: nearly every salon stops here.
    if (!(await this.links.urlFor(brandId, {}))) return null;
    const places = await this.places.open(brandId);
    if (!places.some(({ id }) => id === locationId)) return null;
    return this.links.urlFor(brandId, { locationId });
  }

  /** Opens this booking in the bot, once; null: no bot. */
  async bookingUrl(booking: {
    id: string;
    locationId: string;
  }): Promise<string | null> {
    const { brandId } = await this.locations.getBookingSettings(
      booking.locationId,
    );
    return this.links.bookingUrl({ ...booking, brandId });
  }
}
