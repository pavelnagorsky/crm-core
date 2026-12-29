import { normalizeBookingWidgetTrigger } from '../rules/booking-widget-trigger.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import {
  auditSnapshot,
  auditSnapshotChanges,
} from '../../audit/utils/audit-snapshot.js';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BookingWidget, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { BookingWidgetWithInitializationHistory } from '../interfaces/booking-widget-with-initialization-history.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import {
  BookingWidgetCreated,
  BookingWidgetDeleted,
  BookingWidgetStatusChanged,
  BookingWidgetUpdated,
} from '../events/booking-channel.events.js';
import { SaveBookingWidgetDto } from '../dto/save-booking-widget.dto.js';
import { toBookingFormColumns } from '../rendering/booking-form.js';
import { lockedShowBranding } from '../rules/booking-branding.js';
import {
  BookingChannelPublishService,
  publishedAtFor,
} from './booking-channel-publish.service.js';
import { rethrowPrisma } from '../utils/rethrow-prisma.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { LocationService } from '../../location/services/location.service.js';
import {
  BOOKING_WIDGET_INCLUDE,
  BOOKING_WIDGET_WITH_HISTORY_INCLUDE,
} from '../constants/booking-channel-includes.js';
import { BOOKING_WIDGET_TITLE_INDEX } from '../constants/channel-unique-indexes.js';
import { BookingWidgetWithLocations } from '../interfaces/booking-widget-with-locations.interface.js';
import { ChannelMembersService } from './channel-members.service.js';
import { BookingWidgetAuditSnapshot } from '../interfaces/booking-widget-audit-snapshot.interface.js';

type BookingWidgetWithBrand = BookingWidget & { location: { brandId: string } };

/**
 * Booking widgets: a widget belongs to its own location; «Филиалы» adds other locations of the
 * brand (docs/booking-network-api.md, 3.3). The location of the cabinet route only finds it.
 */
@Injectable()
export class BookingWidgetsService {
  private readonly logger = new Logger(BookingWidgetsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly publishService: BookingChannelPublishService,
    private readonly publisher: DomainEventPublisher,
    private readonly locations: LocationService,
    private readonly members: ChannelMembersService,
  ) {}

  /** Widgets of the location and widgets with it among their locations. */
  async list(
    locationId: string,
  ): Promise<BookingWidgetWithInitializationHistory[]> {
    return this.db.bookingWidget.findMany({
      where: this.reachableFrom(locationId),
      orderBy: { updatedAt: 'desc' },
      include: BOOKING_WIDGET_WITH_HISTORY_INCLUDE,
    });
  }

  /** A widget of the location or with it among its locations; 404 otherwise. */
  async findInLocation(
    locationId: string,
    widgetId: string,
  ): Promise<BookingWidgetWithLocations> {
    const widget = await this.db.bookingWidget.findFirst({
      where: { id: widgetId, ...this.reachableFrom(locationId) },
      include: BOOKING_WIDGET_INCLUDE,
    });
    if (!widget) throw this.notFound();
    return widget;
  }

  /** A widget with its last initializations: the site pages it was embedded on, newest first. */
  async findInLocationWithHistory(
    locationId: string,
    widgetId: string,
  ): Promise<BookingWidgetWithInitializationHistory> {
    const widget = await this.db.bookingWidget.findFirst({
      where: { id: widgetId, ...this.reachableFrom(locationId) },
      include: BOOKING_WIDGET_WITH_HISTORY_INCLUDE,
    });
    if (!widget) throw this.notFound();
    return widget;
  }

  async create(
    locationId: string,
    dto: SaveBookingWidgetDto,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<BookingWidgetWithLocations> {
    if (dto.status === BookingChannelStatus.PUBLISHED)
      await this.publishService.assertTransition(
        locationId,
        BookingChannelStatus.DRAFT,
        dto.status,
      );
    try {
      const widget = await this.db.$transaction(
        async () => {
          const { brandId } = await this.locations.findById(locationId);
          const names = await this.members.activeBrandLocations(brandId);
          const memberIds = this.requestedMembers(
            locationId,
            dto.locationIds ?? [locationId],
            names,
          );
          this.members.assertCanManage(token, memberIds);
          await this.assertTitleAvailable(locationId, dto.title);
          const created = await this.db.bookingWidget.create({
            data: {
              locationId,
              ...this.content(dto),
              showBranding: lockedShowBranding(
                actor,
                dto.form.showBranding,
                null,
              ),
              publishedAt: publishedAtFor(dto.status),
            },
          });
          await this.members.replaceWidgetMembers(created.id, memberIds);
          const saved = await this.reload(created.id);
          await this.record(
            BookingWidgetCreated,
            { widgetId: created.id },
            AuditEvent.BOOKING_WIDGET_CREATED,
            null,
            {
              widget: saved,
              locationNames: this.namesOrNull(memberIds, names),
            },
            actor,
          );
          return saved;
        },
        { retryLabel: 'booking-widget.create' },
      );
      this.logger.log(
        `booking widget created: id=${widget.id} locationId=${locationId}`,
      );
      return widget;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        BOOKING_WIDGET_TITLE_INDEX,
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
      );
    }
  }

  async update(
    locationId: string,
    widgetId: string,
    dto: SaveBookingWidgetDto,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<BookingWidgetWithLocations> {
    const found = await this.findInLocation(locationId, widgetId);
    const ownerId = found.locationId;
    if (found.status !== dto.status)
      await this.publishService.assertTransition(
        ownerId,
        found.status,
        dto.status,
      );
    try {
      const widget = await this.db.$transaction(
        async () => {
          const old = await this.lockWidget(widgetId);
          const oldMembers = await this.currentMembers(old);
          const names = await this.members.activeBrandLocations(
            found.location.brandId,
          );
          const memberIds =
            dto.locationIds === undefined
              ? oldMembers
              : this.requestedMembers(ownerId, dto.locationIds, names);
          this.members.assertCanManage(token, [...oldMembers, ...memberIds]);
          await this.assertTitleAvailable(ownerId, dto.title, widgetId);
          await this.db.bookingWidget.update({
            where: { id: widgetId },
            data: {
              ...this.content(dto),
              showBranding: lockedShowBranding(
                actor,
                dto.form.showBranding,
                old.showBranding,
              ),
              ...(old.status !== dto.status
                ? { publishedAt: publishedAtFor(dto.status) }
                : {}),
            },
          });
          if (dto.locationIds !== undefined)
            await this.members.replaceWidgetMembers(widgetId, memberIds);
          const saved = await this.reload(widgetId);
          await this.record(
            BookingWidgetUpdated,
            { widgetId },
            AuditEvent.BOOKING_WIDGET_UPDATED,
            { widget: old, locationNames: this.namesOrNull(oldMembers, names) },
            {
              widget: saved,
              locationNames: this.namesOrNull(memberIds, names),
            },
            actor,
          );
          return saved;
        },
        { retryLabel: 'booking-widget.update' },
      );
      this.logger.log(
        `booking widget updated: id=${widgetId} locationId=${locationId}`,
      );
      return widget;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        BOOKING_WIDGET_TITLE_INDEX,
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
      );
    }
  }

  async changeStatus(
    locationId: string,
    widgetId: string,
    status: BookingChannelStatus,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<BookingWidgetWithLocations> {
    const found = await this.findInLocation(locationId, widgetId);
    await this.publishService.assertTransition(
      found.locationId,
      found.status,
      status,
    );
    const updated = await this.db.$transaction(
      async () => {
        const old = await this.lockWidget(widgetId);
        this.members.assertCanManage(token, await this.currentMembers(old));
        await this.db.bookingWidget.update({
          where: { id: widgetId },
          data: { status, publishedAt: publishedAtFor(status) },
        });
        const saved = await this.reload(widgetId);
        await this.record(
          BookingWidgetStatusChanged,
          { widgetId, status },
          AuditEvent.BOOKING_WIDGET_STATUS_CHANGED,
          { widget: old, locationNames: null },
          { widget: saved, locationNames: null },
          actor,
        );
        return saved;
      },
      { retryLabel: 'booking-widget.status' },
    );
    this.logger.log(
      `booking widget status: id=${widgetId} locationId=${locationId} status=${status}`,
    );
    return updated;
  }

  async delete(
    locationId: string,
    widgetId: string,
    token: TokenPayloadDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.findInLocation(locationId, widgetId);
    await this.db.$transaction(
      async () => {
        const old = await this.lockWidget(widgetId);
        this.members.assertCanManage(token, await this.currentMembers(old));
        await this.db.bookingWidget.delete({ where: { id: widgetId } });
        await this.record(
          BookingWidgetDeleted,
          { widgetId },
          AuditEvent.BOOKING_WIDGET_DELETED,
          { widget: old, locationNames: null },
          null,
          actor,
        );
      },
      { retryLabel: 'booking-widget.delete' },
    );
    this.logger.log(
      `booking widget deleted: id=${widgetId} locationId=${locationId}`,
    );
  }

  /**
   * A deleted location leaves the locations of every widget. A widget of the deleted location
   * stays hidden with it, its locations untouched: the owner stays one of them. Synced to the
   * current state, so a repeat changes nothing.
   */
  async removeDeletedLocation(
    locationId: string,
    actor: AuditActor,
  ): Promise<void> {
    requireTransaction();
    const widgets = await this.db.bookingWidget.findMany({
      where: { locations: { some: { locationId } }, NOT: { locationId } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of widgets) {
      await withSubjectLock({ type: AuditEntity.BOOKING_WIDGET, id });
      const old = await this.lockWidget(id, false);
      if (!old) continue;
      const rows = await this.db.bookingWidgetLocation.findMany({
        where: { widgetId: id },
        orderBy: { sortOrder: 'asc' },
        select: { locationId: true },
      });
      const allNames = await this.locations.findNames(
        rows.map((row) => row.locationId),
      );
      const active = await this.members.activeBrandLocations(
        old.location.brandId,
      );
      const before = rows
        .map((row) => row.locationId)
        .filter((memberId) => memberId === locationId || active.has(memberId));
      await this.db.bookingWidgetLocation.deleteMany({
        where: { widgetId: id, locationId },
      });
      const after = await this.members.widgetMemberIds(id);
      if (after.length < 2)
        await this.db.bookingWidgetLocation.deleteMany({
          where: { widgetId: id },
        });
      await this.db.bookingWidget.update({
        where: { id },
        data: { updatedAt: new Date() },
      });
      const saved = await this.reload(id);
      await this.record(
        BookingWidgetUpdated,
        { widgetId: id },
        AuditEvent.BOOKING_WIDGET_UPDATED,
        { widget: old, locationNames: this.members.namesOf(before, allNames) },
        { widget: saved, locationNames: this.members.namesOf(after, allNames) },
        actor,
      );
    }
  }

  /** A published widget of an active location with its active members; 404 otherwise. */
  async getPublished(widgetId: string): Promise<BookingWidgetWithLocations> {
    const widget = await this.db.bookingWidget.findFirst({
      where: {
        id: widgetId,
        status: BookingChannelStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: BOOKING_WIDGET_INCLUDE,
    });
    if (!widget) throw this.notFound();
    return widget;
  }

  async recordInitialization(
    widgetId: string,
    url: string | null,
  ): Promise<void> {
    await this.db.$transaction(async () => {
      // Serialize writes per widget so concurrent initializations retain exactly ten entries.
      const widgets = await this.db.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "BookingWidget" WHERE "id" = ${widgetId} FOR UPDATE
      `;
      if (widgets.length === 0) return;
      await this.db.bookingWidgetInitialization.create({
        data: { widgetId, url, createdAt: new Date() },
      });
      const retained = await this.db.bookingWidgetInitialization.findMany({
        where: { widgetId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
        select: { id: true },
      });
      await this.db.bookingWidgetInitialization.deleteMany({
        where: { widgetId, id: { notIn: retained.map((item) => item.id) } },
      });
    });
  }

  /** Widgets the cabinet of a location reaches: its own and those listing it, owner active. */
  private reachableFrom(locationId: string): Prisma.BookingWidgetWhereInput {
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

  /** The checked list of a widget: its own location and other active locations of the brand. */
  private requestedMembers(
    ownerId: string,
    requested: readonly string[],
    names: ReadonlyMap<string, string>,
  ): string[] {
    return this.members.normalize({
      ownerId,
      requested,
      activeBrandIds: new Set(names.keys()),
      minimum: 1,
    });
  }

  /** Active members of a widget with locations, its own location otherwise. */
  private async currentMembers(widget: BookingWidget): Promise<string[]> {
    const members = await this.members.widgetMemberIds(widget.id);
    return members.length > 0 ? members : [widget.locationId];
  }

  private namesOrNull(
    ids: readonly string[],
    names: ReadonlyMap<string, string>,
  ): string | null {
    return ids.length > 1 ? this.members.namesOf(ids, names) : null;
  }

  /** The widget row FOR UPDATE, read again in the transaction; 404 when it is gone (`required`). */
  private async lockWidget(widgetId: string): Promise<BookingWidgetWithBrand>;
  private async lockWidget(
    widgetId: string,
    required: false,
  ): Promise<BookingWidgetWithBrand | null>;
  private async lockWidget(
    widgetId: string,
    required = true,
  ): Promise<BookingWidgetWithBrand | null> {
    requireTransaction();
    await this.db
      .$queryRaw`SELECT "id" FROM "BookingWidget" WHERE "id" = ${widgetId} FOR UPDATE`;
    const widget = await this.db.bookingWidget.findUnique({
      where: { id: widgetId },
      include: { location: { select: { brandId: true } } },
    });
    if (!widget && required) throw this.notFound();
    return widget;
  }

  private reload(widgetId: string): Promise<BookingWidgetWithLocations> {
    return this.db.bookingWidget.findUniqueOrThrow({
      where: { id: widgetId },
      include: BOOKING_WIDGET_INCLUDE,
    });
  }

  private notFound(): AppException {
    return new AppException(
      ErrorCode.BOOKING_WIDGET_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  }

  private async assertTitleAvailable(
    ownerId: string,
    title: string,
    widgetId?: string,
  ): Promise<void> {
    const existing = await this.db.bookingWidget.findFirst({
      where: {
        locationId: ownerId,
        titleKey: title.trim().toLowerCase(),
        ...(widgetId ? { NOT: { id: widgetId } } : {}),
      },
      select: { id: true },
    });
    if (existing)
      throw new AppException(
        ErrorCode.BOOKING_WIDGET_TITLE_EXISTS,
        HttpStatus.CONFLICT,
      );
  }

  private content(dto: SaveBookingWidgetDto) {
    return {
      title: dto.title.trim(),
      titleKey: dto.title.trim().toLowerCase(),
      placement: dto.placement,
      status: dto.status,
      trigger: normalizeBookingWidgetTrigger(dto.placement, dto.trigger),
      buttonPosition: dto.buttonPosition,
      buttonAppearance: { ...dto.buttonAppearance },
      ...(dto.googleAnalyticsId !== undefined
        ? { googleAnalyticsId: dto.googleAnalyticsId }
        : {}),
      ...(dto.yandexMetrikaId !== undefined
        ? { yandexMetrikaId: dto.yandexMetrikaId }
        : {}),
      ...toBookingFormColumns(dto.form),
    };
  }

  private async record<TData>(
    event: DomainEventType<TData>,
    data: TData,
    eventType: AuditEvent,
    before: BookingWidgetAuditSnapshot | null,
    after: BookingWidgetAuditSnapshot | null,
    actor: AuditActor,
  ): Promise<void> {
    const entity = (after ?? before!).widget;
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
      'placement',
      'trigger',
      'buttonPosition',
      'buttonAppearance',
    ] as const satisfies readonly (keyof BookingWidget)[];
    const snapshot = (item: BookingWidgetAuditSnapshot) => ({
      ...auditSnapshot(item.widget, fields),
      // Synthetic: the locations of a widget with two or more by name, «Филиалы» in the journal.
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
      subject: { type: AuditEntity.BOOKING_WIDGET, id: entity.id },
      data,
      audit: {
        entityType: AuditEntity.BOOKING_WIDGET,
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
