import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { LocationOpennessService } from '../../booking-channels/services/location-openness.service.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { BOOKING_PAGE_PATH } from '../../client-notifications/loyalty/constants/loyalty-notices.constants.js';
import { bookingPageLink } from '../../client-notifications/loyalty/rules/abonement-notice.rules.js';
import { shortLinkOrigin } from '../../client-notifications/rules/sms-link.rules.js';
import { mapUrl } from '../../client-notifications/telegram/rules/map-url.js';
import { LocationService } from '../../location/services/location.service.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';

/** Locations the bot of a business books in: chosen by the owner, open for online booking, with a published page. */
@Injectable()
export class BotPlaces {
  private readonly origin: string;

  constructor(
    private readonly locations: LocationService,
    private readonly settings: ClientBotSettingsService,
    private readonly openness: LocationOpennessService,
    private readonly links: BookingPageLinksService,
    private readonly billing: BillingFacade,
    config: ConfigService,
  ) {
    this.origin = shortLinkOrigin(
      config.get<IFrontendConfig>('frontend')!.domain,
    );
  }

  /** Empty: online booking is closed. */
  async open(brandId: string): Promise<BotPlace[]> {
    const [isPaid, ids] = await Promise.all([
      this.billing.isOnlineBookingOpen(brandId),
      this.settings.openLocationIds(brandId),
    ]);
    if (!isPaid) return [];
    const open = await this.openness.openLocationIds(ids);
    const places = await this.describe(ids.filter((id) => open.has(id)));
    return places.filter(({ pageUrl }) => pageUrl);
  }

  /** Those the bot tells about, also while they take no bookings. */
  async listed(brandId: string): Promise<BotPlace[]> {
    return this.describe(await this.settings.openLocationIds(brandId));
  }

  /** A location of the business whatever its state: of a booking made before. */
  async find(locationId: string): Promise<BotPlace> {
    const [place] = await this.describe([locationId]);
    return place;
  }

  /** Where the salon answers the phone, when nothing can be booked. */
  async phoneOf(
    brandId: string,
    locationId: string | null,
  ): Promise<string | null> {
    const all = await this.locations.listByBrand(brandId);
    return (
      all.find(({ id }) => id === locationId)?.phone ??
      all.find(({ phone }) => phone)?.phone ??
      null
    );
  }

  private async describe(ids: string[]): Promise<BotPlace[]> {
    const [links, locations] = await Promise.all([
      this.links.pathsByLocation(ids),
      Promise.all(ids.map((id) => this.locations.getBookingSettings(id))),
    ]);
    const shown = await this.links.performersShown(
      [...links.values()].map(({ pageId }) => pageId),
    );
    return locations.map((location) => ({
      // As the page of a booking does without a published one.
      ...(shown.get(links.get(location.id)?.pageId ?? '') ?? {
        showStaff: true,
        showResources: false,
      }),
      id: location.id,
      brandId: location.brandId,
      name: location.name,
      city: location.city,
      address: location.addressLine,
      phone: location.phone,
      timezone: location.timezone,
      currency: location.currency,
      terms: locationTerms(location),
      mapUrl: mapUrl(location),
      pageUrl: bookingPageLink(
        this.origin,
        BOOKING_PAGE_PATH,
        links.get(location.id)?.path,
      ),
    }));
  }
}
