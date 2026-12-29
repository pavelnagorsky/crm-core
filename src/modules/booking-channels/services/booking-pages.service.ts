import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { draftBookingFormCaption } from '../rules/draft-booking-form-caption.rules.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import {
  auditSnapshot,
  auditSnapshotChanges,
} from '../../audit/utils/audit-snapshot.js';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BookingPage, BookingVisibility, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { FilesService } from '../../files/services/files.service.js';
import { LocationService } from '../../location/services/location.service.js';
import {
  BookingPageCreated,
  BookingPageDeleted,
  BookingPageStatusChanged,
  BookingPageUpdated,
} from '../events/booking-channel.events.js';
import { PUBLIC_BOOKING_PAGE_LIST_CACHE } from '../cache/public-booking-page-list.cache.js';
import { BOOKING_PAGE_INCLUDE } from '../constants/booking-channel-includes.js';
import {
  DRAFT_BOOKING_FORM_HEADLINE,
} from '../constants/booking-page-draft.constants.js';
import { BOOKING_PAGE_SLUG_INDEX } from '../constants/channel-unique-indexes.js';
import { SaveBookingPageDto } from '../dto/save-booking-page.dto.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { SlugAvailabilityReason } from '../enums/slug-availability-reason.enum.js';
import { BookingPageAuditSnapshot } from '../interfaces/booking-page-audit-snapshot.interface.js';
import { BookingNetworkPageSummary } from '../interfaces/booking-network-page-summary.interface.js';
import { BookingPageWithLocations } from '../interfaces/booking-page-with-locations.interface.js';
import { PublicBookingPageListEntry } from '../interfaces/public-booking-page-list-entry.interface.js';
import { PublicBookingPageListResult } from '../interfaces/public-booking-page-list-result.interface.js';
import { PublishedBookingPageMatch } from '../interfaces/published-booking-page-match.interface.js';
import { SetupBookingPageRef } from '../interfaces/setup-booking-page-ref.interface.js';
import { SlugAvailability } from '../interfaces/slug-availability.interface.js';
import { toBookingFormColumns } from '../rendering/booking-form.js';
import { DEFAULT_BOOKING_PALETTE_ID } from '../rendering/booking-palette.presets.js';
import { sanitizeBookingHtml } from '../rendering/booking-html.js';
import { lockedShowBranding } from '../rules/booking-branding.js';
import { pageLimitViolation } from '../rules/booking-page-limits.js';
import { bookingPagePath } from '../rules/booking-page-path.js';
import { draftSlugCandidates } from '../rules/booking-page-draft-slug.js';
import { classifySlug } from '../rules/booking-page-slug.js';
import { nextAnchor } from '../rules/channel-members.js';
import { bookingPageMoved } from '../utils/booking-page-moved.js';
import { rethrowPrisma } from '../utils/rethrow-prisma.js';
import {
  BookingChannelPublishService,
  publishedAtFor,
} from './booking-channel-publish.service.js';
import { BookingPageLinksService } from './booking-page-links.service.js';
import { ChannelMembersService } from './channel-members.service.js';

const COVER_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const HTML_MAX_LENGTH = 20_000;
const SLUG_LOOKUP_MAX_LENGTH = 80;

/**
 * Booking pages: a page of one location or the network page of the brand (docs/booking-network-api.md).
 * The location of the cabinet route only finds the page; the anchor and the members decide the
 * rest (address, publishing, statistics).
 */
@Injectable()
export class BookingPagesService {
  private readonly logger = new Logger(BookingPagesService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly filesService: FilesService,
    private readonly publishService: BookingChannelPublishService,
    private readonly publisher: DomainEventPublisher,
    private readonly cache: AppCacheService,
    private readonly locations: LocationService,
    private readonly members: ChannelMembersService,
    private readonly links: BookingPageLinksService,
  ) {}

  /** The page of the location and the network page it is a member of. */
  async list(locationId: string): Promise<BookingPageWithLocations[]> {
    return this.db.bookingPage.findMany({
      where: this.reachableFrom(locationId),
      include: BOOKING_PAGE_INCLUDE,
      orderBy: { updatedAt: 'desc' },
    });
  }

  /** The network page of the location's brand with its active members; null without one. */
  async findNetwork(
    locationId: string,
  ): Promise<BookingNetworkPageSummary | null> {
    const { brandId } = await this.locations.findById(locationId);
    const page = await this.db.bookingPage.findFirst({
      where: this.networkOf(brandId),
      include: {
        locations: {
          where: { location: ACTIVE_LOCATION_WHERE },
          select: { locationId: true },
        },
      },
    });
    if (!page) return null;
    const { locations, ...rest } = page;
    return {
      page: rest,
      locationCount: locations.length,
      includesLocation: locations.some(
        (member) => member.locationId === locationId,
      ),
    };
  }

  /** A page whose anchor or member is the location; 404 otherwise. */
  async findInLocation(
    locationId: string,
    pageId: string,
  ): Promise<BookingPageWithLocations> {
    const page = await this.db.bookingPage.findFirst({
      where: { id: pageId, ...this.reachableFrom(locationId) },
      include: BOOKING_PAGE_INCLUDE,
    });
    if (!page)
      throw new AppException(
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return page;
  }

  /** Whether the slug is free; the page being edited keeps its own slug. */
  checkSlug(rawSlug: string, pageId?: string): Promise<SlugAvailability> {
    return this.slugAvailability(rawSlug, pageId);
  }

  async create(
    locationId: string,
    dto: SaveBookingPageDto,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<BookingPageWithLocations> {
    const scope = dto.scope ?? BookingPageScope.LOCATION;
    const coverFileId = await this.resolveCover(dto.coverFileId);
    const content = this.content(dto, coverFileId);
    try {
      const page = await this.db.$transaction(
        async () => {
          const { brandId } = await this.locations.findById(locationId);
          await AdvisoryLock.xact('booking-page-limits', brandId);
          const names = await this.members.activeBrandLocations(brandId);
          const memberIds = this.requestedMembers(scope, dto, names);
          this.members.assertCanManage(
            token,
            scope === BookingPageScope.NETWORK ? memberIds : [locationId],
          );
          const violation = pageLimitViolation(scope, {
            ownPageExists:
              scope === BookingPageScope.LOCATION &&
              (await this.ownPageExists(locationId)),
            networkPageExists:
              scope === BookingPageScope.NETWORK &&
              (await this.networkPageExists(brandId)),
          });
          if (violation) throw new AppException(violation, HttpStatus.CONFLICT);
          await this.assertSlugAvailable(dto.slug);
          const created = await this.db.bookingPage.create({
            data: {
              locationId: nextAnchor(memberIds, locationId),
              scope,
              ...content,
              showBranding: lockedShowBranding(
                actor,
                dto.form.showBranding,
                null,
              ),
            },
          });
          await this.claimSlug(created, null);
          await this.members.replacePageMembers(created.id, memberIds);
          const saved = await this.reload(created.id);
          await this.record(
            BookingPageCreated,
            { pageId: created.id },
            AuditEvent.BOOKING_PAGE_CREATED,
            null,
            { page: saved, locationNames: this.namesOrNull(memberIds, names) },
            actor,
          );
          return saved;
        },
        { retryLabel: 'booking-page.create' },
      );
      await this.invalidatePublicList();
      this.logger.log(
        `booking page created: id=${page.id} locationId=${page.locationId} scope=${scope} slug=${page.slug}`,
      );
      return page;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        BOOKING_PAGE_SLUG_INDEX,
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
      );
    }
  }

  /**
   * The draft page of a new location (docs/onboarding-plan.md): the address from the brand name,
   * default texts and palette. Only the owner publishes it. Nothing happens when the location
   * already has a page of its own; a slug taken meanwhile fails the call, and the retry picks the
   * next one.
   */
  async createDraft(locationId: string, actor: AuditActor): Promise<void> {
    const location = await this.locations.findPublicProfile(locationId);
    const candidates = draftSlugCandidates(location.brand.name, location.name);
    const taken = new Set(
      (
        await this.db.bookingPage.findMany({
          where: { slug: { in: candidates } },
          select: { slug: true },
        })
      ).map((page) => page.slug),
    );
    const slug = candidates.find((candidate) => !taken.has(candidate));
    if (!slug) {
      this.logger.warn(
        `booking page draft skipped, no free slug: locationId=${locationId}`,
      );
      return;
    }
    const page = await this.db.$transaction(async () => {
      await withSubjectLock({ type: AuditEntity.LOCATION, id: locationId });
      await AdvisoryLock.xact('booking-page-limits', location.brandId);
      if (await this.ownPageExists(locationId)) return null;
      const created = await this.db.bookingPage.create({
        data: {
          locationId,
          title: location.name,
          heading: location.name,
          slug,
          palette: DEFAULT_BOOKING_PALETTE_ID,
          headline: DRAFT_BOOKING_FORM_HEADLINE,
          caption: draftBookingFormCaption(
            location.features,
            locationTerms(location).person,
          ),
          showStaff: true,
          showResources: false,
          showBranding: true,
        },
      });
      await this.claimSlug(created, null);
      await this.record(
        BookingPageCreated,
        { pageId: created.id },
        AuditEvent.BOOKING_PAGE_CREATED,
        null,
        { page: created, locationNames: null },
        actor,
      );
      return created;
    });
    if (page)
      this.logger.log(
        `booking page draft created: id=${page.id} locationId=${locationId} slug=${page.slug}`,
      );
  }

  async update(
    locationId: string,
    pageId: string,
    dto: SaveBookingPageDto,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<BookingPageWithLocations> {
    const found = await this.findInLocation(locationId, pageId);
    const coverFileId = await this.resolveCover(dto.coverFileId);
    const content = this.content(dto, coverFileId);
    try {
      const page = await this.db.$transaction(
        async () => {
          const brandId = found.location.brandId;
          await AdvisoryLock.xact('booking-page-limits', brandId);
          const old = await this.lockPage(pageId, found);
          const network = old.scope === BookingPageScope.NETWORK;
          const oldMembers = network
            ? await this.members.pageMemberIds(pageId)
            : [old.locationId];
          const names = await this.members.activeBrandLocations(brandId);
          const memberIds = this.requestedMembers(old.scope, dto, names);
          this.members.assertCanManage(token, [
            ...oldMembers,
            ...(network ? memberIds : []),
          ]);
          await this.assertSlugAvailable(dto.slug, pageId);
          const updated = await this.db.bookingPage.update({
            where: { id: pageId },
            data: {
              ...content,
              ...(network
                ? { locationId: nextAnchor(memberIds, old.locationId) }
                : {}),
              showBranding: lockedShowBranding(
                actor,
                dto.form.showBranding,
                old.showBranding,
              ),
            },
          });
          await this.claimSlug(updated, old.slug);
          if (network) await this.members.replacePageMembers(pageId, memberIds);
          const saved = await this.reload(pageId);
          await this.record(
            BookingPageUpdated,
            { pageId },
            AuditEvent.BOOKING_PAGE_UPDATED,
            {
              page: old,
              locationNames: network
                ? this.members.namesOf(oldMembers, names)
                : null,
            },
            {
              page: saved,
              locationNames: network
                ? this.members.namesOf(memberIds, names)
                : null,
            },
            actor,
          );
          return saved;
        },
        { retryLabel: 'booking-page.update' },
      );
      await this.invalidatePublicList();
      this.logger.log(
        `booking page updated: id=${pageId} locationId=${locationId}`,
      );
      return page;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        BOOKING_PAGE_SLUG_INDEX,
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
      );
    }
  }

  async changeStatus(
    locationId: string,
    pageId: string,
    status: BookingChannelStatus,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<BookingPageWithLocations> {
    const found = await this.findInLocation(locationId, pageId);
    const updated = await this.db.$transaction(
      async () => {
        await AdvisoryLock.xact('booking-page-limits', found.location.brandId);
        const old = await this.lockPage(pageId, found);
        const memberIds = await this.currentMembers(old);
        this.members.assertCanManage(token, memberIds);
        if (old.scope === BookingPageScope.NETWORK)
          await this.publishService.assertNetworkTransition(
            memberIds,
            old.status,
            status,
          );
        else
          await this.publishService.assertTransition(
            old.locationId,
            old.status,
            status,
          );
        await this.db.bookingPage.update({
          where: { id: pageId },
          data: { status, publishedAt: publishedAtFor(status) },
        });
        const saved = await this.reload(pageId);
        await this.record(
          BookingPageStatusChanged,
          { pageId, status },
          AuditEvent.BOOKING_PAGE_STATUS_CHANGED,
          { page: old, locationNames: null },
          { page: saved, locationNames: null },
          actor,
        );
        return saved;
      },
      { retryLabel: 'booking-page.status' },
    );
    await this.invalidatePublicList();
    this.logger.log(
      `booking page status: id=${pageId} locationId=${locationId} status=${status}`,
    );
    return updated;
  }

  async delete(
    locationId: string,
    pageId: string,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<void> {
    const found = await this.findInLocation(locationId, pageId);
    await this.db.$transaction(
      async () => {
        await AdvisoryLock.xact('booking-page-limits', found.location.brandId);
        const old = await this.lockPage(pageId, found);
        this.members.assertCanManage(token, await this.currentMembers(old));
        await this.db.bookingPage.delete({ where: { id: pageId } });
        await this.record(
          BookingPageDeleted,
          { pageId },
          AuditEvent.BOOKING_PAGE_DELETED,
          { page: old, locationNames: null },
          null,
          actor,
        );
      },
      { retryLabel: 'booking-page.delete' },
    );
    await this.invalidatePublicList();
    this.logger.log(
      `booking page deleted: id=${pageId} locationId=${locationId}`,
    );
  }

  /**
   * A deleted location leaves every network page; a page whose anchor it was gets the first
   * member as its anchor. Synced to the current state, so a repeat changes nothing.
   */
  async removeDeletedLocation(
    locationId: string,
    actor: AuditActor,
  ): Promise<void> {
    requireTransaction();
    const pages = await this.db.bookingPage.findMany({
      where: { locations: { some: { locationId } } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of pages) {
      await withSubjectLock({ type: AuditEntity.BOOKING_PAGE, id });
      const old = await this.lockPage(id);
      if (!old) continue;
      const before = await this.memberNames(id, old.location.brandId, [
        locationId,
      ]);
      await this.db.bookingPageLocation.deleteMany({
        where: { pageId: id, locationId },
      });
      const memberIds = await this.members.pageMemberIds(id);
      await this.db.bookingPage.update({
        where: { id },
        data: { locationId: nextAnchor(memberIds, old.locationId) },
      });
      const saved = await this.reload(id);
      const names = await this.members.activeBrandLocations(
        old.location.brandId,
      );
      await this.record(
        BookingPageUpdated,
        { pageId: id },
        AuditEvent.BOOKING_PAGE_UPDATED,
        { page: old, locationNames: before },
        { page: saved, locationNames: this.members.namesOf(memberIds, names) },
        actor,
      );
    }
  }

  /** A new location of a brand with a network page joins it at the end. A deleted one does not. */
  async addCreatedLocation(
    locationId: string,
    brandId: string,
    actor: AuditActor,
  ): Promise<void> {
    requireTransaction();
    const network = await this.db.bookingPage.findFirst({
      where: this.networkOf(brandId),
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!network) return;
    await withSubjectLock({ type: AuditEntity.BOOKING_PAGE, id: network.id });
    const old = await this.lockPage(network.id);
    if (!old) return;
    const names = await this.members.activeBrandLocations(brandId);
    if (!names.has(locationId)) return;
    const oldMembers = await this.members.pageMemberIds(network.id);
    if (oldMembers.includes(locationId)) return;
    const last = await this.db.bookingPageLocation.aggregate({
      where: { pageId: network.id },
      _max: { sortOrder: true },
    });
    await this.db.bookingPageLocation.create({
      data: {
        pageId: network.id,
        locationId,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await this.db.bookingPage.update({
      where: { id: network.id },
      data: { updatedAt: new Date() },
    });
    const saved = await this.reload(network.id);
    await this.record(
      BookingPageUpdated,
      { pageId: network.id },
      AuditEvent.BOOKING_PAGE_UPDATED,
      { page: old, locationNames: this.members.namesOf(oldMembers, names) },
      {
        page: saved,
        locationNames: this.members.namesOf([...oldMembers, locationId], names),
      },
      actor,
    );
  }

  /**
   * The root of a published page by its current slug; a former slug answers 404 BOOKING_PAGE_MOVED
   * with the current one (docs/booking-network-api.md, 4.6).
   */
  async getPublishedBySlug(slug: string): Promise<BookingPageWithLocations> {
    const { page, moved } = await this.findPublishedBySlug(slug);
    if (moved) throw bookingPageMoved(bookingPagePath(page.slug));
    return page;
  }

  /**
   * A published page by its slug or a former one: a location page of an active location, a network
   * page with an active member. The current slug wins over a former one; 404 otherwise.
   */
  async findPublishedBySlug(slug: string): Promise<PublishedBookingPageMatch> {
    const normalized = slug.trim().toLowerCase();
    if (
      slug.length > SLUG_LOOKUP_MAX_LENGTH ||
      classifySlug(normalized) !== 'OK'
    )
      throw this.notFound();
    const page = await this.db.bookingPage.findFirst({
      where: { slug: normalized, ...this.publishedWhere() },
      include: BOOKING_PAGE_INCLUDE,
    });
    if (page) return { page, moved: false };
    const moved = await this.db.bookingPage.findFirst({
      where: {
        slugRedirects: { some: { oldSlug: normalized } },
        ...this.publishedWhere(),
      },
      include: BOOKING_PAGE_INCLUDE,
    });
    if (!moved) throw this.notFound();
    return { page: moved, moved: true };
  }

  /** A published page by id for its public events; 404 otherwise. */
  async getPublished(pageId: string): Promise<BookingPageWithLocations> {
    const page = await this.db.bookingPage.findFirst({
      where: { id: pageId, ...this.publishedWhere() },
      include: BOOKING_PAGE_INCLUDE,
    });
    if (!page) throw this.notFound();
    return page;
  }

  /**
   * The published network page of the brand where the location is a member; null without one.
   * Read for the «Ещё филиалы» of a location page.
   */
  async findPublishedNetworkOf(
    locationId: string,
  ): Promise<BookingPageWithLocations | null> {
    return this.db.bookingPage.findFirst({
      where: {
        scope: BookingPageScope.NETWORK,
        status: BookingChannelStatus.PUBLISHED,
        locations: { some: { locationId, location: ACTIVE_LOCATION_WHERE } },
      },
      include: BOOKING_PAGE_INCLUDE,
    });
  }

  /**
   * Pages for the sitemap (docs/booking-network-tech.md, 2.9): location pages of PUBLIC locations,
   * network roots with a PUBLIC member, and addresses of PUBLIC members without a page of their own.
   */
  async listPublished(
    page: number,
    pageSize: number,
  ): Promise<PublicBookingPageListResult> {
    const all = await this.cache.getOrLoad(
      PUBLIC_BOOKING_PAGE_LIST_CACHE,
      {},
      () => this.loadPublicList(),
    );
    const offset = (page - 1) * pageSize;
    return {
      items: all.slice(offset, offset + pageSize),
      totalItems: all.length,
    };
  }

  /**
   * The page the launch screen of a location shows: its own published page, else the published
   * network page it is a member of, else its own draft; with its path.
   */
  async forSetup(locationId: string): Promise<SetupBookingPageRef | null> {
    const pages = await this.db.bookingPage.findMany({
      where: {
        OR: [
          { locationId, scope: BookingPageScope.LOCATION },
          {
            scope: BookingPageScope.NETWORK,
            status: BookingChannelStatus.PUBLISHED,
            locations: { some: { locationId } },
          },
        ],
      },
      include: {
        locations: {
          where: { locationId },
          include: { location: { select: { bookingSlug: true } } },
        },
      },
      orderBy: [{ publishedAt: 'asc' }, { createdAt: 'asc' }],
    });
    const published = (scope: BookingPageScope) =>
      pages.find(
        (page) =>
          page.scope === scope &&
          page.status === BookingChannelStatus.PUBLISHED,
      );
    const chosen =
      published(BookingPageScope.LOCATION) ??
      published(BookingPageScope.NETWORK) ??
      pages.find((page) => page.scope === BookingPageScope.LOCATION);
    if (!chosen) return null;
    const { locations, ...page } = chosen;
    return {
      page,
      path: bookingPagePath(
        page.slug,
        page.scope === BookingPageScope.NETWORK
          ? locations[0]?.location.bookingSlug
          : null,
      ),
    };
  }

  invalidatePublicList(): Promise<void> {
    return this.cache.invalidate(CacheDependency.publicBookingPages());
  }

  private async loadPublicList(): Promise<PublicBookingPageListEntry[]> {
    const publicLocation = {
      ...ACTIVE_LOCATION_WHERE,
      bookingVisibility: BookingVisibility.PUBLIC,
    };
    const [ownPages, networks] = await Promise.all([
      this.db.bookingPage.findMany({
        where: {
          scope: BookingPageScope.LOCATION,
          status: BookingChannelStatus.PUBLISHED,
          location: publicLocation,
        },
        select: { slug: true, updatedAt: true },
      }),
      this.db.bookingPage.findMany({
        where: {
          scope: BookingPageScope.NETWORK,
          status: BookingChannelStatus.PUBLISHED,
          locations: { some: { location: publicLocation } },
        },
        select: {
          slug: true,
          updatedAt: true,
          locations: {
            where: { location: publicLocation },
            select: {
              locationId: true,
              location: { select: { bookingSlug: true, updatedAt: true } },
            },
          },
        },
      }),
    ]);
    const withOwnPage = await this.links.ownPagePaths(
      networks.flatMap((page) =>
        page.locations.map((member) => member.locationId),
      ),
    );
    const entries: PublicBookingPageListEntry[] = [
      ...ownPages.map((page) => ({
        slug: page.slug,
        locationSlug: null,
        updatedAt: page.updatedAt,
      })),
      ...networks.flatMap((page) => [
        { slug: page.slug, locationSlug: null, updatedAt: page.updatedAt },
        ...page.locations
          .filter((member) => !withOwnPage.has(member.locationId))
          .map((member) => ({
            slug: page.slug,
            locationSlug: member.location.bookingSlug,
            updatedAt:
              member.location.updatedAt > page.updatedAt
                ? member.location.updatedAt
                : page.updatedAt,
          })),
      ]),
    ];
    return entries.sort(
      (a, b) =>
        a.slug.localeCompare(b.slug) ||
        (a.locationSlug ?? '').localeCompare(b.locationSlug ?? ''),
    );
  }

  /** Pages the cabinet of a location reaches: its own and network pages with it, anchor active. */
  private reachableFrom(locationId: string): Prisma.BookingPageWhereInput {
    return {
      location: ACTIVE_LOCATION_WHERE,
      OR: [
        { locationId },
        {
          locations: { some: { locationId, location: ACTIVE_LOCATION_WHERE } },
        },
      ],
    };
  }

  /**
   * The network page of the brand: one with an active member. Its anchor may be a deleted location
   * the membership subscriber has not synced yet.
   */
  private networkOf(brandId: string): Prisma.BookingPageWhereInput {
    return {
      scope: BookingPageScope.NETWORK,
      location: { brandId },
      locations: { some: { location: ACTIVE_LOCATION_WHERE } },
    };
  }

  private publishedWhere(): Prisma.BookingPageWhereInput {
    return {
      status: BookingChannelStatus.PUBLISHED,
      OR: [
        { scope: BookingPageScope.LOCATION, location: ACTIVE_LOCATION_WHERE },
        {
          scope: BookingPageScope.NETWORK,
          locations: { some: { location: ACTIVE_LOCATION_WHERE } },
        },
      ],
    };
  }

  /** The members a save asks for: the checked list of a network page, none for a location page. */
  private requestedMembers(
    scope: BookingPageScope,
    dto: SaveBookingPageDto,
    names: ReadonlyMap<string, string>,
  ): string[] {
    if (scope === BookingPageScope.LOCATION) {
      if (dto.locationIds !== undefined)
        throw new AppException(
          ErrorCode.BOOKING_CHANNEL_LOCATIONS_INVALID,
          HttpStatus.BAD_REQUEST,
        );
      return [];
    }
    return this.members.normalize({
      requested: dto.locationIds ?? [],
      activeBrandIds: new Set(names.keys()),
      minimum: 2,
    });
  }

  /** Active members of a network page, the anchor of a location page. */
  private async currentMembers(page: BookingPage): Promise<string[]> {
    return page.scope === BookingPageScope.NETWORK
      ? this.members.pageMemberIds(page.id)
      : [page.locationId];
  }

  private async memberNames(
    pageId: string,
    brandId: string,
    extraIds: readonly string[],
  ): Promise<string> {
    const rows = await this.db.bookingPageLocation.findMany({
      where: { pageId },
      orderBy: { sortOrder: 'asc' },
      select: { locationId: true },
    });
    const names = await this.locations.findNames(
      rows.map((row) => row.locationId),
    );
    const active = await this.members.activeBrandLocations(brandId);
    return rows
      .map((row) => row.locationId)
      .filter((id) => active.has(id) || extraIds.includes(id))
      .map((id) => names.get(id) ?? id)
      .join(', ');
  }

  private namesOrNull(
    ids: readonly string[],
    names: ReadonlyMap<string, string>,
  ): string | null {
    return ids.length > 0 ? this.members.namesOf(ids, names) : null;
  }

  private async ownPageExists(locationId: string): Promise<boolean> {
    return (
      (await this.db.bookingPage.findFirst({
        where: { locationId, scope: BookingPageScope.LOCATION },
        select: { id: true },
      })) !== null
    );
  }

  private async networkPageExists(brandId: string): Promise<boolean> {
    return (
      (await this.db.bookingPage.findFirst({
        where: this.networkOf(brandId),
        select: { id: true },
      })) !== null
    );
  }

  /** The page row FOR UPDATE, read again in the transaction; 404 when it is gone. */
  private async lockPage(
    pageId: string,
  ): Promise<(BookingPage & { location: { brandId: string } }) | null>;
  private async lockPage(
    pageId: string,
    found: BookingPageWithLocations,
  ): Promise<BookingPage & { location: { brandId: string } }>;
  private async lockPage(
    pageId: string,
    found?: BookingPageWithLocations,
  ): Promise<(BookingPage & { location: { brandId: string } }) | null> {
    requireTransaction();
    await this.db
      .$queryRaw`SELECT "id" FROM "BookingPage" WHERE "id" = ${pageId} FOR UPDATE`;
    const page = await this.db.bookingPage.findUnique({
      where: { id: pageId },
      include: { location: { select: { brandId: true } } },
    });
    if (!page && found) throw this.notFound();
    return page;
  }

  private reload(pageId: string): Promise<BookingPageWithLocations> {
    return this.db.bookingPage.findUniqueOrThrow({
      where: { id: pageId },
      include: BOOKING_PAGE_INCLUDE,
    });
  }

  /**
   * Called once the row holds its slug (after the write, so a page renamed away from this slug
   * meanwhile has committed its row): a former address with this slug is dropped, the new owner
   * wins, also when the page takes its own former slug back; the slug it left leads to it. Rows
   * point at the page, so renames never chain. Availability ignores former addresses.
   */
  private async claimSlug(
    page: Pick<BookingPage, 'id' | 'slug'>,
    left: string | null,
  ): Promise<void> {
    requireTransaction();
    await this.db.bookingPageSlugRedirect.deleteMany({
      where: { oldSlug: page.slug },
    });
    if (left === null || left === page.slug) return;
    await this.db.bookingPageSlugRedirect.upsert({
      where: { oldSlug: left },
      create: { oldSlug: left, bookingPageId: page.id },
      update: { bookingPageId: page.id, createdAt: new Date() },
    });
  }

  private async slugAvailability(
    rawSlug: string,
    pageId?: string,
  ): Promise<SlugAvailability> {
    const slug = rawSlug.trim().toLowerCase();
    const kind = classifySlug(slug);
    if (kind === SlugAvailabilityReason.INVALID)
      return { isAvailable: false, reason: SlugAvailabilityReason.INVALID };
    if (kind === SlugAvailabilityReason.RESERVED)
      return { isAvailable: false, reason: SlugAvailabilityReason.RESERVED };
    const existing = await this.db.bookingPage.findUnique({
      // Soft deletion retains the row and its globally unique slug.
      where: { slug },
      select: { id: true },
    });
    if (!existing || existing.id === pageId)
      return { isAvailable: true, reason: null };
    return { isAvailable: false, reason: SlugAvailabilityReason.TAKEN };
  }

  private async assertSlugAvailable(
    slug: string,
    pageId?: string,
  ): Promise<void> {
    const availability = await this.slugAvailability(slug, pageId);
    if (availability.reason === SlugAvailabilityReason.INVALID)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
    if (availability.reason === SlugAvailabilityReason.RESERVED)
      throw new AppException(
        ErrorCode.BOOKING_PAGE_SLUG_RESERVED,
        HttpStatus.BAD_REQUEST,
      );
    if (!availability.isAvailable)
      throw new AppException(
        ErrorCode.BOOKING_PAGE_SLUG_TAKEN,
        HttpStatus.CONFLICT,
      );
  }

  private async resolveCover(fileId: string | null): Promise<string | null> {
    if (!fileId) return null;
    const file = await this.filesService.findById(fileId);
    if (!COVER_MIME_TYPES.has(file.mimeType)) {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_COVER_INVALID,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return file.id;
  }

  private content(dto: SaveBookingPageDto, coverFileId: string | null) {
    const html = sanitizeBookingHtml(dto.html);
    if (html.length > HTML_MAX_LENGTH) {
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
    }
    return {
      title: dto.title,
      heading: dto.heading,
      slug: dto.slug.trim().toLowerCase(),
      tagline: dto.tagline,
      html,
      metaTitle: dto.metaTitle,
      metaDescription: dto.metaDescription,
      ...(dto.googleAnalyticsId !== undefined
        ? { googleAnalyticsId: dto.googleAnalyticsId }
        : {}),
      ...(dto.yandexMetrikaId !== undefined
        ? { yandexMetrikaId: dto.yandexMetrikaId }
        : {}),
      coverFileId,
      ...toBookingFormColumns(dto.form),
    };
  }

  private notFound(): AppException {
    return new AppException(
      ErrorCode.BOOKING_PAGE_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  }

  private async record<TData>(
    event: DomainEventType<TData>,
    data: TData,
    eventType: AuditEvent,
    before: BookingPageAuditSnapshot | null,
    after: BookingPageAuditSnapshot | null,
    actor: AuditActor,
  ): Promise<void> {
    const entity = (after ?? before!).page;
    const fields = [
      'title',
      'status',
      'googleAnalyticsId',
      'yandexMetrikaId',
      'palette',
      'customBackground',
      'customSurface',
      'customText',
      'customMuted',
      'customAccent',
      'customAccentText',
      'headline',
      'caption',
      'showStaff',
      'showResources',
      'showBranding',
      'heading',
      'slug',
      'tagline',
      'html',
      'metaTitle',
      'metaDescription',
      'coverFileId',
    ] as const satisfies readonly (keyof BookingPage)[];
    const snapshot = (item: BookingPageAuditSnapshot) => ({
      ...auditSnapshot(item.page, fields),
      // Synthetic: the locations of a network page by name, «Филиалы» in the journal.
      locationIds: item.locationNames,
    });
    const changes =
      before && after
        ? auditSnapshotChanges(snapshot(before), snapshot(after))
        : undefined;
    if (before && after && changes?.length === 0) return;
    await this.publisher.publish(event, {
      locationId: entity.locationId,
      actor,
      subject: { type: AuditEntity.BOOKING_PAGE, id: entity.id },
      data,
      audit: {
        entityType: AuditEntity.BOOKING_PAGE,
        entityId: entity.id,
        eventType,
        actionType:
          before == null
            ? AuditActionType.CREATE
            : after == null
              ? AuditActionType.DELETE
              : AuditActionType.MODIFY,
        payload: { title: entity.title, changes },
      },
    });
  }
}
