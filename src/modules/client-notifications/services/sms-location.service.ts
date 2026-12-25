import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { certificatePublicUrl } from '../../loyalty/rules/certificate-code.rules.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';
import { SmsLocationProfile } from '../interfaces/sms-location-profile.interface.js';
import {
  mailingLinkSample,
  mailingLinkUrl,
  shortLinkHost,
  shortLinkOrigin,
} from '../rules/sms-link.rules.js';
import { smsAddress } from '../rules/sms-text.rules.js';
import { BOOKING_PAGE_PATH } from '../loyalty/constants/loyalty-notices.constants.js';
import { bookingPageLink } from '../loyalty/rules/abonement-notice.rules.js';
import { BookingShortLinkService } from './booking-short-link.service.js';

/** A public token of the real length (11 characters), for the worst-case length of `{link}` of a certificate. */
const CERTIFICATE_LINK_SAMPLE_TOKEN = 'Ab3dE7kLmNp';

/** Location values SMS texts are rendered and measured with; read through the cached profiles. */
@Injectable()
export class SmsLocationService {
  private readonly frontendDomain: string;
  /** `klendo.by`: mailing links carry no scheme, as the booking links. */
  private readonly host: string;

  constructor(
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly shortLinks: BookingShortLinkService,
    private readonly bookingLinks: BookingPageLinksService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
    this.host = shortLinkHost(this.frontendDomain);
  }

  /** Inside a transaction pass `tx`: it is read there, not through the cache. */
  async profile(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<SmsLocationProfile> {
    const location = await this.locations.findWithBrand(locationId, tx);
    return {
      timezone: location.timezone,
      currency: location.currency,
      salon: location.brand.name,
      address: smsAddress(location.city, location.addressLine),
      locationPhone: location.phone ?? '',
      terms: locationTerms(location),
    };
  }

  /** «Собирать отзывы» of the location: off means no review requests at all. */
  async reviewsEnabled(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return (await this.locations.getBookingSettings(locationId, tx))
      .reviewsEnabled;
  }

  async lengthContext(locationId: string): Promise<SmsLengthContext> {
    const [profile, longestStaff, links] = await Promise.all([
      this.profile(locationId),
      this.longestStaffName([locationId]),
      this.bookingLinks.pathsByLocation([locationId]),
    ]);
    const link = this.shortLinks.sample();
    return {
      salon: profile.salon,
      address: profile.address || null,
      locationPhone: profile.locationPhone || null,
      longestStaff,
      link,
      bookingPageLink:
        bookingPageLink(
          this.host,
          BOOKING_PAGE_PATH,
          links.get(locationId)?.path,
        ) ?? link,
      certificateLink: certificatePublicUrl(
        this.frontendDomain,
        CERTIFICATE_LINK_SAMPLE_TOKEN,
      ),
      currency: profile.currency,
    };
  }

  /** The booking page of the location for a message about a series; empty and null without one. */
  async bookingPage(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ sms: string; email: string | null }> {
    const links = await this.bookingLinks.pathsByLocation([locationId], tx);
    const path = links.get(locationId)?.path;
    return {
      sms: bookingPageLink(this.host, BOOKING_PAGE_PATH, path) ?? '',
      email: bookingPageLink(
        shortLinkOrigin(this.frontendDomain),
        BOOKING_PAGE_PATH,
        path,
      ),
    };
  }

  /** The `{link}` of a mailing message: `klendo.by/r/<code>`. */
  mailingLink(code: string): string {
    return mailingLinkUrl(this.host, code);
  }

  /**
   * Values for the worst-case length of a mailing text of a brand (docs/mailings-api.md, section
   * 4): the brand name, the longest staff name of all its locations, a mailing link of the real
   * length. A mailing has no address or phone of a location. `locationIds` are the active
   * locations of the brand, the oldest first.
   */
  async mailingLengthContext(
    locationIds: readonly string[],
  ): Promise<SmsLengthContext> {
    const [first] = locationIds;
    const [profile, longestStaff] = await Promise.all([
      first ? this.profile(first) : null,
      this.longestStaffName(locationIds),
    ]);
    return {
      salon: profile?.salon ?? '',
      address: null,
      locationPhone: null,
      longestStaff,
      link: mailingLinkSample(this.host),
      bookingPageLink: mailingLinkSample(this.host),
      certificateLink: certificatePublicUrl(
        this.frontendDomain,
        CERTIFICATE_LINK_SAMPLE_TOKEN,
      ),
      currency: profile?.currency ?? '',
    };
  }

  /** Longest name of an active staff member of these locations; empty without staff. */
  private async longestStaffName(
    locationIds: readonly string[],
  ): Promise<string> {
    const lists = await Promise.all(
      locationIds.map((locationId) =>
        this.staff.listActiveWithServices(locationId),
      ),
    );
    return lists
      .flat()
      .map((member) => member.name.trim())
      .reduce(
        (longest, name) => (name.length > longest.length ? name : longest),
        '',
      );
  }
}
