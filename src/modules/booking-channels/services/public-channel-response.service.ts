import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { HttpStatus, Injectable } from '@nestjs/common';
import regularExpressions from '../../../shared/regular-expressions.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingSetupResponseDto } from '../../bookings/dto/booking-setup-response.dto.js';
import { LocationPublicProfile } from '../../location/interfaces/location-public-profile.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { LocationReviewsOverviewDto } from '../../reviews/dto/location-reviews-overview.dto.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingPageWithLocations } from '../interfaces/booking-page-with-locations.interface.js';
import { BookingWidgetWithLocations } from '../interfaces/booking-widget-with-locations.interface.js';
import { ChannelMemberMatch } from '../interfaces/channel-member-match.interface.js';
import { ChannelWithLocations } from '../interfaces/channel-with-locations.interface.js';
import { PublicChannelLocationView } from '../interfaces/public-channel-location-view.interface.js';
import { PublicChannelView } from '../interfaces/public-channel-view.interface.js';
import { PublishedBookingPageMatch } from '../interfaces/published-booking-page-match.interface.js';
import { channelLocationIds, channelLocations } from '../rules/channel-locations.js';
import { bookingPagePath } from '../rules/booking-page-path.js';
import { nextAnchor } from '../rules/channel-members.js';
import { bookingPageMoved } from '../utils/booking-page-moved.js';
import { BookingPageLinksService } from './booking-page-links.service.js';
import { BookingPagesService } from './booking-pages.service.js';
import { LocationOpennessService } from './location-openness.service.js';

const BOOKING_SLUG_MAX_LENGTH = 48;

/** A widget response always carries the form setup of its location. */
type PublicWidgetView = PublicChannelView & { setup: BookingSetupResponseDto };

/**
 * Public answers of pages and widgets (docs/booking-network-api.md, section 4): the root of a
 * channel and the address of one of its locations. A member answers even while it is closed: the
 * form shows the closed location; only open members are listed for the location step.
 */
@Injectable()
export class PublicChannelResponseService {
  constructor(
    private readonly pages: BookingPagesService,
    private readonly locations: LocationService,
    private readonly openness: LocationOpennessService,
    private readonly links: BookingPageLinksService,
    private readonly bookings: BookingsFacade,
    private readonly reviews: ReviewsFacade,
    private readonly bonusProgram: BonusProgramFacade,
  ) {}

  /** The root of a page: a location page, or the location step of a network page. */
  async page(page: BookingPageWithLocations): Promise<PublicChannelView> {
    if (page.scope === BookingPageScope.NETWORK) {
      const memberIds = channelLocationIds(page);
      const location = await this.locations.findPublicProfile(
        nextAnchor(memberIds, page.locationId),
      );
      return {
        location,
        setup: null,
        reviews: null,
        locations: await this.openLocations(memberIds),
        network: null,
        bonusProgramEnabled: await this.bonusProgram.isEnabled(location.brandId),
      };
    }
    const view = await this.formOf(page.locationId);
    const network = await this.pages.findPublishedNetworkOf(page.locationId);
    return {
      ...view,
      locations: null,
      network: network
        ? {
            slug: network.slug,
            locations: await this.openLocations(channelLocationIds(network)),
          }
        : null,
    };
  }

  /**
   * The address of a location of a network page; 404 for a location page or a non-member. A former
   * page or location address answers 404 BOOKING_PAGE_MOVED with the current path.
   */
  async pageLocation(
    { page, moved }: PublishedBookingPageMatch,
    bookingSlug: string,
  ): Promise<PublicChannelView> {
    if (page.scope !== BookingPageScope.NETWORK)
      throw new AppException(ErrorCode.BOOKING_PAGE_NOT_FOUND, HttpStatus.NOT_FOUND);
    const member = await this.memberBySlug(page, bookingSlug, ErrorCode.BOOKING_PAGE_NOT_FOUND);
    if (moved || member.moved)
      throw bookingPageMoved(bookingPagePath(page.slug, member.location.bookingSlug));
    const [view, locations] = await Promise.all([
      this.formOf(member.location.id),
      this.openLocations(channelLocationIds(page)),
    ]);
    return { ...view, locations, network: null };
  }

  /** The root of a widget: its own location, with the location step of a widget with locations. */
  async widget(widget: BookingWidgetWithLocations): Promise<PublicWidgetView> {
    const [view, locations] = await Promise.all([
      this.formOf(widget.locationId),
      this.widgetLocations(widget),
    ]);
    return { ...view, locations, network: null };
  }

  /**
   * The address of a location of a widget (its own included); 404 for a location outside it. A
   * former address answers as the current one: the `location` attribute and «#klendo-<branch>»
   * links on the salon's site keep working.
   */
  async widgetLocation(
    widget: BookingWidgetWithLocations,
    bookingSlug: string,
  ): Promise<PublicWidgetView> {
    const member = await this.memberBySlug(widget, bookingSlug, ErrorCode.BOOKING_WIDGET_NOT_FOUND);
    const [view, locations] = await Promise.all([
      this.formOf(member.location.id),
      this.widgetLocations(widget),
    ]);
    return { ...view, locations, network: null };
  }

  private widgetLocations(
    widget: BookingWidgetWithLocations,
  ): Promise<PublicChannelLocationView[]> | null {
    return widget.locations.length > 1
      ? this.openLocations(channelLocationIds(widget))
      : null;
  }

  /**
   * The member with this address, else the member that left it (docs/booking-network-api.md, 4.6);
   * the parameter is checked before any query.
   */
  private async memberBySlug(
    channel: ChannelWithLocations,
    bookingSlug: string,
    notFound: ErrorCodeEntry,
  ): Promise<ChannelMemberMatch> {
    const slug = bookingSlug.trim().toLowerCase();
    if (slug.length > BOOKING_SLUG_MAX_LENGTH || !regularExpressions.bookingPageSlug.test(slug))
      throw new AppException(notFound, HttpStatus.NOT_FOUND);
    const members = channelLocations(channel);
    const current = members.find((location) => location.bookingSlug === slug);
    if (current) return { location: current, moved: false };
    const formerId = await this.locations.findIdByFormerBookingSlug(channel.location.brandId, slug);
    const former = members.find((location) => location.id === formerId);
    if (!former) throw new AppException(notFound, HttpStatus.NOT_FOUND);
    return { location: former, moved: true };
  }

  /** Open locations among the members, in the members' order. */
  private async openLocations(memberIds: readonly string[]): Promise<PublicChannelLocationView[]> {
    const open = await this.openness.openLocationIds(memberIds);
    const ids = memberIds.filter((id) => open.has(id));
    const [settings, own] = await Promise.all([
      Promise.all(ids.map((id) => this.locations.getBookingSettings(id))),
      this.links.ownPagePaths(ids),
    ]);
    return settings.map((location) => ({
      location,
      pagePath: own.get(location.id)?.path ?? null,
    }));
  }

  /** The form of a location: its profile, setup, reviews and the bonus program of its brand. */
  private async formOf(locationId: string): Promise<PublicWidgetView> {
    const location = await this.locations.findPublicProfile(locationId);
    const [{ setup, reviews }, bonusProgramEnabled] = await Promise.all([
      this.loadSetup(location),
      this.bonusProgram.isEnabled(location.brandId),
    ]);
    return { location, setup, reviews, locations: null, network: null, bonusProgramEnabled };
  }

  /** Setup plus review data; both stay empty when the location turned reviews off. */
  private async loadSetup(location: LocationPublicProfile): Promise<{
    setup: BookingSetupResponseDto;
    reviews: LocationReviewsOverviewDto | null;
  }> {
    const [setup, overview] = await Promise.all([
      this.bookings.getBookingSetup(location.id),
      location.reviewsEnabled
        ? this.reviews.getLocationOverview(location.id)
        : null,
    ]);
    const staffSummaries = location.reviewsEnabled
      ? await this.reviews.getStaffSummaries(
          location.id,
          setup.staff.map((staff) => staff.id),
        )
      : undefined;
    return {
      setup: BookingSetupResponseDto.fromEntity(
        setup,
        locationTerms(location),
        staffSummaries,
      ),
      reviews: overview
        ? LocationReviewsOverviewDto.fromOverview(overview)
        : null,
    };
  }
}
