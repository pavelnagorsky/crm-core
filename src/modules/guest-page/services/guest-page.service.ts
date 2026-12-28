import { Injectable } from '@nestjs/common';
import { Client, Location } from '@prisma/client';
import { subMonths } from 'date-fns';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingPageScope } from '../../booking-channels/enums/booking-page-scope.enum.js';
import { BookingPageWithLocations } from '../../booking-channels/interfaces/booking-page-with-locations.interface.js';
import { DEFAULT_PERFORMERS_SHOWN } from '../../booking-channels/rules/performers-shown.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { BookingPagesService } from '../../booking-channels/services/booking-pages.service.js';
import { LocationOpennessService } from '../../booking-channels/services/location-openness.service.js';
import { GuestVisit } from '../../bookings/interfaces/guest-visit.type.js';
import { BookingClientTokenService } from '../../bookings/services/booking-client-token.service.js';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { PublicLoyaltyCertificateDto } from '../../loyalty-public/dto/public-loyalty-certificate.dto.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { AbonementPublicReadsService } from '../../loyalty/services/abonement-public-reads.service.js';
import { ClientBonusView } from '../../loyalty/services/client-bonus-view.service.js';
import { PhoneTokenService } from '../../phone-verification/services/phone-token.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import {
  HISTORY_MONTHS,
  HISTORY_SHOWN,
  UPCOMING_SHOWN,
} from '../constants/guest-page.constants.js';
import { GuestLocationDto } from '../dto/guest-location.dto.js';
import { GuestPageDto } from '../dto/guest-page.dto.js';
import { GuestVisitContext } from '../interfaces/guest-visit-context.interface.js';
import {
  canBeRated,
  limitedTo,
  pastVisit,
  upcomingVisit,
} from '../rules/guest-visit.rules.js';

/**
 * «Мои записи и бонусы» of a client in the business of a booking page (docs/guest-page-api.md). Reads only, by the phone
 * the client confirmed on the Klendo site; the number of queries does not grow with the number of visits.
 */
@Injectable()
export class GuestPageService {
  constructor(
    private readonly phoneTokens: PhoneTokenService,
    private readonly pages: BookingPagesService,
    private readonly links: BookingPageLinksService,
    private readonly openness: LocationOpennessService,
    private readonly billing: BillingFacade,
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly visits: ClientVisitsReadService,
    private readonly bookingTokens: BookingClientTokenService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly reviews: ReviewsFacade,
    private readonly bonuses: ClientBonusView,
    private readonly abonements: AbonementPublicReadsService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  async find(
    slug: string,
    phoneToken: string | undefined,
    now = new Date(),
  ): Promise<GuestPageDto> {
    const phone = await this.phoneTokens.resolveOwn(phoneToken, now);
    const { page } = await this.pages.findPublishedBySlug(slug);
    const { brandId } = page.location;
    const [client, all, isPaid] = await Promise.all([
      this.clients.findByPhoneForBooking(brandId, phone),
      this.locations.listByBrand(brandId),
      this.billing.isOnlineBookingOpen(brandId),
    ]);
    const open =
      isPaid && !client?.bannedAt
        ? await this.openness.openLocationIds(all.map(({ id }) => id))
        : new Set<string>();
    const canBook = pageLocationIds(page).some((id) => open.has(id));
    if (!client)
      return {
        known: false,
        canBook,
        locations: [],
        upcoming: [],
        history: [],
        bonus: null,
        level: null,
        abonements: [],
        certificates: [],
      };
    const [visits, loyalty] = await Promise.all([
      this.visitsOf(client, all, open, now),
      this.loyaltyOf(client, all, now),
    ]);
    const mentioned = new Set([
      ...[...visits.upcoming, ...visits.history].map((v) => v.locationId),
      ...[...loyalty.abonements, ...loyalty.certificates].flatMap(
        ({ locationIds }) => locationIds ?? [],
      ),
    ]);
    return {
      known: true,
      canBook,
      locations: all
        .filter(({ id }) => mentioned.has(id))
        .map(GuestLocationDto.fromEntity),
      ...visits,
      ...loyalty,
    };
  }

  private async visitsOf(
    client: Client,
    all: readonly Location[],
    open: ReadonlySet<string>,
    now: Date,
  ): Promise<Pick<GuestPageDto, 'upcoming' | 'history'>> {
    const of = { brandId: client.brandId, clientId: client.id };
    const [upcoming, history] = await Promise.all([
      this.visits.current(of, UPCOMING_SHOWN, now),
      this.visits.completedSince(
        of,
        subMonths(now, HISTORY_MONTHS),
        HISTORY_SHOWN,
      ),
    ]);
    const contextOf = await this.contextOf(upcoming, history, all, open, now);
    return {
      upcoming: upcoming.map((visit) => upcomingVisit(visit, contextOf(visit))),
      history: history.map((visit) => pastVisit(visit, contextOf(visit))),
    };
  }

  private async contextOf(
    upcoming: readonly GuestVisit[],
    history: readonly GuestVisit[],
    all: readonly Location[],
    open: ReadonlySet<string>,
    now: Date,
  ): Promise<(visit: GuestVisit) => GuestVisitContext> {
    const byId = new Map(all.map((location) => [location.id, location]));
    const locationOf = (visit: GuestVisit) => byId.get(visit.locationId)!;
    const visited = [...upcoming, ...history].map((v) => v.locationId);
    const [links, bookableServiceIds, reviewed] = await Promise.all([
      this.links.pathsByLocation(visited),
      this.catalog.bookableServiceIds(
        history
          .filter(({ locationId }) => open.has(locationId))
          .flatMap(({ items }) => items.map(({ serviceId }) => serviceId)),
      ),
      this.reviews.findReviewedBookingIds(
        history
          .filter((v) => canBeRated(v, locationOf(v).reviewsEnabled, now))
          .map(({ id }) => id),
      ),
    ]);
    const shown = await this.links.performersShown(
      [...links.values()].map(({ pageId }) => pageId),
    );
    return (visit) => {
      const link = links.get(visit.locationId);
      return {
        location: locationOf(visit),
        shown: shown.get(link?.pageId ?? '') ?? DEFAULT_PERFORMERS_SHOWN,
        bookingPath: open.has(visit.locationId) ? (link?.path ?? null) : null,
        bookableServiceIds,
        isReviewed: reviewed.has(visit.id),
        now,
        tokenOf: (id) => this.bookingTokens.generateClientToken(id),
      };
    };
  }

  private async loyaltyOf(
    { brandId, id }: Client,
    all: readonly Location[],
    now: Date,
  ): Promise<
    Pick<GuestPageDto, 'bonus' | 'level' | 'abonements' | 'certificates'>
  > {
    const allIds = all.map((location) => location.id);
    const [bonuses, abonements, certificates] = await Promise.all([
      this.bonuses.of(brandId, id),
      this.abonements.usableForClient(brandId, id, allIds, now),
      this.loyalty.findUsableForClient(brandId, id, allIds),
    ]);
    const level = bonuses?.level;
    return {
      bonus:
        bonuses && level
          ? {
              balance: bonuses.balance,
              burnOn: bonuses.burnOn,
              rewardType: level.rewardType,
              servicesPercent: level.servicesPercent,
              productsPercent: level.productsPercent,
            }
          : null,
      level:
        bonuses?.hasLevels && level
          ? { name: level.name, reviewOn: level.reviewOn }
          : null,
      abonements: abonements.map((abonement) => ({
        ...abonement,
        locationIds: limitedTo(abonement.locationIds, allIds),
      })),
      certificates: certificates.flatMap((account) =>
        account.code
          ? [
              {
                ...PublicLoyaltyCertificateDto.fromAccount(
                  account,
                  account.code,
                  now,
                ),
                locationIds: limitedTo(
                  allIds.filter((locationId) =>
                    this.loyalty.isValidAtLocation(account, locationId),
                  ),
                  allIds,
                ),
              },
            ]
          : [],
      ),
    };
  }
}

function pageLocationIds(page: BookingPageWithLocations): string[] {
  return (page.scope as BookingPageScope) === BookingPageScope.NETWORK
    ? page.locations.map(({ locationId }) => locationId)
    : [page.locationId];
}
