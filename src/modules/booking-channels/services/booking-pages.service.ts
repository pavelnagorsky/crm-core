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
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { FilesService } from '../../files/services/files.service.js';
import {
  BookingPageCreated,
  BookingPageDeleted,
  BookingPageStatusChanged,
  BookingPageUpdated,
} from '../events/booking-channel.events.js';
import { PUBLIC_BOOKING_PAGE_LIST_CACHE } from '../cache/public-booking-page-list.cache.js';
import { SaveBookingPageDto } from '../dto/save-booking-page.dto.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { SlugAvailabilityReason } from '../enums/slug-availability-reason.enum.js';
import { BookingPageWithCover } from '../interfaces/booking-page-with-cover.interface.js';
import { PublicBookingPageListResult } from '../interfaces/public-booking-page-list-result.interface.js';
import { SlugAvailability } from '../interfaces/slug-availability.interface.js';
import { toBookingFormColumns } from '../rendering/booking-form.js';
import { lockedShowBranding } from '../rules/booking-branding.js';
import { sanitizeBookingHtml } from '../rendering/booking-html.js';
import { classifySlug } from '../rules/booking-page-slug.js';
import { rethrowPrisma } from '../utils/rethrow-prisma.js';
import {
  BookingChannelPublishService,
  publishedAtFor,
} from './booking-channel-publish.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { LocationService } from '../../location/services/location.service.js';
import {
  DRAFT_BOOKING_FORM_CAPTION,
  DRAFT_BOOKING_FORM_HEADLINE,
} from '../constants/booking-page-draft.constants.js';
import { DEFAULT_BOOKING_PALETTE_ID } from '../rendering/booking-palette.presets.js';
import { draftSlugCandidates } from '../rules/booking-page-draft-slug.js';
import { PublishedPageRef } from '../interfaces/published-page-ref.interface.js';

const COVER_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const HTML_MAX_LENGTH = 20_000;
const SLUG_LOOKUP_MAX_LENGTH = 80;

const pageInclude = { coverFile: true } satisfies Prisma.BookingPageInclude;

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
  ) {}

  async list(locationId: string): Promise<BookingPageWithCover[]> {
    return this.db.bookingPage.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, locationId },
      include: pageInclude,
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findInLocation(
    locationId: string,
    pageId: string,
  ): Promise<BookingPageWithCover> {
    const page = await this.db.bookingPage.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: pageId, locationId },
      include: pageInclude,
    });
    if (!page)
      throw new AppException(
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return page;
  }

  async checkSlug(
    locationId: string,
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
      select: { id: true, locationId: true },
    });
    if (
      !existing ||
      (existing.id === pageId && existing.locationId === locationId)
    ) {
      return { isAvailable: true, reason: null };
    }
    return { isAvailable: false, reason: SlugAvailabilityReason.TAKEN };
  }

  async create(
    locationId: string,
    dto: SaveBookingPageDto,
    actor: AuditActor,
  ): Promise<BookingPageWithCover> {
    const existing = await this.db.bookingPage.findFirst({
      where: { locationId },
      select: { id: true },
    });
    if (existing) {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_ALREADY_EXISTS,
        HttpStatus.CONFLICT,
      );
    }
    await this.assertSlugAvailable(locationId, dto.slug);
    const coverFileId = await this.resolveCover(locationId, dto.coverFileId);
    try {
      const page = await this.db.$transaction(async (tx) => {
        const created = await tx.bookingPage.create({
          data: {
            locationId,
            ...this.content(dto, coverFileId),
            showBranding: lockedShowBranding(
              actor,
              dto.form.showBranding,
              null,
            ),
          },
          include: pageInclude,
        });
        await this.record(
          tx,
          BookingPageCreated,
          { pageId: created.id },
          AuditEvent.BOOKING_PAGE_CREATED,
          null,
          created,
          actor,
        );
        return created;
      });
      await this.invalidatePublicList();
      this.logger.log(
        `booking page created: id=${page.id} locationId=${locationId} slug=${page.slug}`,
      );
      return page;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        ErrorCode.BOOKING_PAGE_SLUG_TAKEN,
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
      );
    }
  }

  /**
   * The draft page of a new location (docs/onboarding-plan.md): the address from the brand name,
   * default texts and palette. Only the owner publishes it. Nothing happens when the location
   * already has a page; a slug taken meanwhile fails the call, and the retry picks the next one.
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
      this.logger.warn(`booking page draft skipped, no free slug: locationId=${locationId}`);
      return;
    }
    const page = await this.db.$transaction(async (tx) => {
      await withSubjectLock(tx, { type: AuditEntity.LOCATION, id: locationId });
      const existing = await tx.bookingPage.findFirst({
        where: { locationId },
        select: { id: true },
      });
      if (existing) return null;
      const created = await tx.bookingPage.create({
        data: {
          locationId,
          title: location.name,
          heading: location.name,
          slug,
          palette: DEFAULT_BOOKING_PALETTE_ID,
          headline: DRAFT_BOOKING_FORM_HEADLINE,
          caption: DRAFT_BOOKING_FORM_CAPTION,
          showStaff: true,
          showBranding: true,
        },
      });
      await this.record(
        tx,
        BookingPageCreated,
        { pageId: created.id },
        AuditEvent.BOOKING_PAGE_CREATED,
        null,
        created,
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
    actor: AuditActor,
  ): Promise<BookingPageWithCover> {
    const old = await this.findInLocation(locationId, pageId);
    await this.assertSlugAvailable(locationId, dto.slug, pageId);
    const coverFileId = await this.resolveCover(locationId, dto.coverFileId);
    try {
      const page = await this.db.$transaction(async (tx) => {
        const saved = await tx.bookingPage.update({
          where: { id: pageId },
          data: {
            ...this.content(dto, coverFileId),
            showBranding: lockedShowBranding(
              actor,
              dto.form.showBranding,
              old.showBranding,
            ),
          },
          include: pageInclude,
        });
        await this.record(
          tx,
          BookingPageUpdated,
          { pageId },
          AuditEvent.BOOKING_PAGE_UPDATED,
          old,
          saved,
          actor,
        );
        return saved;
      });
      await this.invalidatePublicList();
      this.logger.log(
        `booking page updated: id=${pageId} locationId=${locationId}`,
      );
      return page;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        ErrorCode.BOOKING_PAGE_SLUG_TAKEN,
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
      );
    }
  }

  async changeStatus(
    locationId: string,
    pageId: string,
    status: BookingChannelStatus,
    actor: AuditActor,
  ): Promise<BookingPageWithCover> {
    const page = await this.findInLocation(locationId, pageId);
    await this.publishService.assertTransition(locationId, page.status, status);
    const updated = await this.db.$transaction(async (tx) => {
      const saved = await tx.bookingPage.update({
        where: { id: pageId },
        data: { status, publishedAt: publishedAtFor(status) },
        include: pageInclude,
      });
      await this.record(
        tx,
        BookingPageStatusChanged,
        { pageId, status },
        AuditEvent.BOOKING_PAGE_STATUS_CHANGED,
        page,
        saved,
        actor,
      );
      return saved;
    });
    await this.invalidatePublicList();
    this.logger.log(
      `booking page status: id=${pageId} locationId=${locationId} status=${status}`,
    );
    return updated;
  }

  async delete(
    locationId: string,
    pageId: string,
    actor: AuditActor,
  ): Promise<void> {
    const old = await this.findInLocation(locationId, pageId);
    await this.db.$transaction(async (tx) => {
      await tx.bookingPage.delete({ where: { id: pageId } });
      await this.record(
        tx,
        BookingPageDeleted,
        { pageId },
        AuditEvent.BOOKING_PAGE_DELETED,
        old,
        null,
        actor,
      );
    });
    await this.invalidatePublicList();
    this.logger.log(
      `booking page deleted: id=${pageId} locationId=${locationId}`,
    );
  }

  async getPublishedBySlug(slug: string): Promise<BookingPageWithCover> {
    if (slug.length > SLUG_LOOKUP_MAX_LENGTH) {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    const normalized = slug.trim().toLowerCase();
    if (classifySlug(normalized) !== 'OK') {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    const page = await this.db.bookingPage.findFirst({
      where: {
        slug: normalized,
        status: BookingChannelStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: pageInclude,
    });
    if (!page)
      throw new AppException(
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return page;
  }

  async listPublished(
    page: number,
    pageSize: number,
  ): Promise<PublicBookingPageListResult> {
    const all = await this.cache.getOrLoad(
      PUBLIC_BOOKING_PAGE_LIST_CACHE,
      {},
      () =>
        this.db.bookingPage.findMany({
          where: {
            status: BookingChannelStatus.PUBLISHED,
            // PRIVATE locations do not accept public bookings, so their pages are not indexable.
            location: {
              ...ACTIVE_LOCATION_WHERE,
              bookingVisibility: BookingVisibility.PUBLIC,
            },
          },
          select: { slug: true, updatedAt: true },
          orderBy: { slug: 'asc' },
        }),
    );
    const offset = (page - 1) * pageSize;
    return {
      items: all.slice(offset, offset + pageSize),
      totalItems: all.length,
    };
  }

  /**
   * The slug of the earliest published page of each location that has one (a location may
   * have several), by location id. Locations without a published page are absent.
   */
  async publishedSlugsByLocation(
    locationIds: readonly string[],
  ): Promise<Map<string, string>> {
    const pages = await this.publishedPagesByLocation(locationIds);
    return new Map([...pages].map(([locationId, page]) => [locationId, page.slug]));
  }

  /** The earliest published page of each location that has one, with its id, by location id. */
  async publishedPagesByLocation(
    locationIds: readonly string[],
  ): Promise<Map<string, PublishedPageRef>> {
    if (locationIds.length === 0) return new Map();
    const pages = await this.db.bookingPage.findMany({
      where: {
        locationId: { in: [...locationIds] },
        status: BookingChannelStatus.PUBLISHED,
      },
      select: { id: true, locationId: true, slug: true },
      orderBy: [{ publishedAt: 'asc' }, { createdAt: 'asc' }],
    });
    const result = new Map<string, PublishedPageRef>();
    for (const page of pages)
      if (!result.has(page.locationId))
        result.set(page.locationId, { id: page.id, slug: page.slug });
    return result;
  }

  /** The slug of the page while it is published at an active location; null otherwise. */
  async publishedSlug(pageId: string): Promise<string | null> {
    const page = await this.db.bookingPage.findFirst({
      where: {
        id: pageId,
        status: BookingChannelStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
      select: { slug: true },
    });
    return page?.slug ?? null;
  }

  /** The location of a published page of an active location; 404 otherwise. */
  async getPublishedLocationId(pageId: string): Promise<string> {
    const page = await this.db.bookingPage.findFirst({
      where: {
        id: pageId,
        status: BookingChannelStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
      select: { locationId: true },
    });
    if (!page) {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    return page.locationId;
  }

  private invalidatePublicList(): Promise<void> {
    return this.cache.invalidate(CacheDependency.publicBookingPages());
  }

  private async assertSlugAvailable(
    locationId: string,
    slug: string,
    pageId?: string,
  ): Promise<void> {
    const availability = await this.checkSlug(locationId, slug, pageId);
    if (availability.reason === SlugAvailabilityReason.INVALID) {
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (availability.reason === SlugAvailabilityReason.RESERVED) {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_SLUG_RESERVED,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!availability.isAvailable) {
      throw new AppException(
        ErrorCode.BOOKING_PAGE_SLUG_TAKEN,
        HttpStatus.CONFLICT,
      );
    }
  }

  private async resolveCover(
    locationId: string,
    fileId: string | null,
  ): Promise<string | null> {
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
  private async record<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    eventType: AuditEvent,
    before: BookingPage | null,
    after: BookingPage | null,
    actor: AuditActor,
  ): Promise<void> {
    const entity = after ?? before!;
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
      'showBranding',
      'heading',
      'slug',
      'tagline',
      'html',
      'metaTitle',
      'metaDescription',
      'coverFileId',
    ] as const satisfies readonly (keyof BookingPage)[];
    const changes =
      before && after
        ? auditSnapshotChanges(
            auditSnapshot(before, fields),
            auditSnapshot(after, fields),
          )
        : undefined;
    if (before && after && changes?.length === 0) return;
    await this.publisher.publish(tx, event, {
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
