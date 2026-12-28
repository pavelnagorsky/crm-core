import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingPageLink } from '../interfaces/booking-page-link.interface.js';
import { PerformersShown } from '../interfaces/performers-shown.interface.js';
import { bookingPagePath } from '../rules/booking-page-path.js';

/**
 * The one source of links to the booking of a location (docs/booking-network-tech.md, 2.8): its own
 * published page, else its address in the published network page of the brand. Openness is not
 * checked: a link must not depend on the schedule.
 */
@Injectable()
export class BookingPageLinksService {
  constructor(private readonly db: DatabaseService) {}

  /** The earliest published page of each location's own (`LOCATION` scope), by location id. */
  async ownPagePaths(
    locationIds: readonly string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, BookingPageLink>> {
    if (locationIds.length === 0) return new Map();
    const pages = await db.bookingPage.findMany({
      where: {
        locationId: { in: [...new Set(locationIds)] },
        scope: BookingPageScope.LOCATION,
        status: BookingChannelStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
      select: { id: true, locationId: true, slug: true },
      orderBy: [{ publishedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const result = new Map<string, BookingPageLink>();
    for (const page of pages)
      if (!result.has(page.locationId))
        result.set(page.locationId, { pageId: page.id, path: page.slug });
    return result;
  }

  /** Where links to each location lead; locations without a published page are absent. */
  async pathsByLocation(
    locationIds: readonly string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, BookingPageLink>> {
    const result = await this.ownPagePaths(locationIds, db);
    const rest = [...new Set(locationIds)].filter((id) => !result.has(id));
    if (rest.length === 0) return result;
    const members = await db.bookingPageLocation.findMany({
      where: {
        locationId: { in: rest },
        location: ACTIVE_LOCATION_WHERE,
        page: {
          scope: BookingPageScope.NETWORK,
          status: BookingChannelStatus.PUBLISHED,
        },
      },
      select: {
        locationId: true,
        location: { select: { bookingSlug: true } },
        page: { select: { id: true, slug: true } },
      },
      orderBy: { pageId: 'asc' },
    });
    for (const member of members)
      if (!result.has(member.locationId))
        result.set(member.locationId, {
          pageId: member.page.id,
          path: bookingPagePath(member.page.slug, member.location.bookingSlug),
        });
    return result;
  }

  /**
   * The page of the business itself, where «Мои записи» lives (docs/guest-page-api.md): the published network page, else
   * the earliest published page of a location; null without one.
   */
  async brandPageSlug(brandId: string): Promise<string | null> {
    const inBrand = { brandId, ...ACTIVE_LOCATION_WHERE };
    const pages = await this.db.bookingPage.findMany({
      where: {
        status: BookingChannelStatus.PUBLISHED,
        OR: [
          { scope: BookingPageScope.LOCATION, location: inBrand },
          {
            scope: BookingPageScope.NETWORK,
            locations: { some: { location: inBrand } },
          },
        ],
      },
      select: { slug: true, scope: true },
      orderBy: [{ publishedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const network = pages.find(
      ({ scope }) => (scope as BookingPageScope) === BookingPageScope.NETWORK,
    );
    return (network ?? pages[0])?.slug ?? null;
  }

  /** Whom each page lets a guest see and pick. */
  async performersShown(
    pageIds: readonly string[],
  ): Promise<Map<string, PerformersShown>> {
    const pages = await this.db.bookingPage.findMany({
      where: { id: { in: [...new Set(pageIds)] } },
      select: { id: true, showStaff: true, showResources: true },
    });
    return new Map(pages.map(({ id, ...shown }) => [id, shown]));
  }

  /**
   * The path of a published page for a location of it: the slug of a location page, the location
   * address in a network page; null when the page is not published or the location left it.
   */
  async pathFor(pageId: string, locationId: string): Promise<string | null> {
    const page = await this.db.bookingPage.findFirst({
      where: {
        id: pageId,
        status: BookingChannelStatus.PUBLISHED,
        OR: [
          { scope: BookingPageScope.LOCATION, location: ACTIVE_LOCATION_WHERE },
          { scope: BookingPageScope.NETWORK },
        ],
      },
      select: {
        slug: true,
        scope: true,
        locations: {
          where: { locationId, location: ACTIVE_LOCATION_WHERE },
          select: { location: { select: { bookingSlug: true } } },
        },
      },
    });
    if (!page) return null;
    if (page.scope === BookingPageScope.LOCATION) return page.slug;
    const [member] = page.locations;
    return member
      ? bookingPagePath(page.slug, member.location.bookingSlug)
      : null;
  }
}
