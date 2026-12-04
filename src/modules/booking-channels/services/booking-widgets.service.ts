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
import { BookingWidgetWithInitializationHistory } from '../interfaces/booking-widget-with-initialization-history.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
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

@Injectable()
export class BookingWidgetsService {
  private readonly logger = new Logger(BookingWidgetsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly publishService: BookingChannelPublishService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async list(
    locationId: string,
  ): Promise<BookingWidgetWithInitializationHistory[]> {
    return this.db.bookingWidget.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, locationId },
      orderBy: { updatedAt: 'desc' },
      include: {
        initializationHistory: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        },
      },
    });
  }

  async findInLocation(
    locationId: string,
    widgetId: string,
  ): Promise<BookingWidget> {
    const widget = await this.db.bookingWidget.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: widgetId, locationId },
    });
    if (!widget)
      throw new AppException(
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return widget;
  }

  /** A widget with its last initializations: the site pages it was embedded on, newest first. */
  async findInLocationWithHistory(
    locationId: string,
    widgetId: string,
  ): Promise<BookingWidgetWithInitializationHistory> {
    const widget = await this.db.bookingWidget.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: widgetId, locationId },
      include: {
        initializationHistory: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        },
      },
    });
    if (!widget)
      throw new AppException(
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return widget;
  }

  async create(
    locationId: string,
    dto: SaveBookingWidgetDto,
    actor: AuditActor,
  ): Promise<BookingWidget> {
    if (dto.status === BookingChannelStatus.PUBLISHED) {
      await this.publishService.assertTransition(
        locationId,
        BookingChannelStatus.DRAFT,
        dto.status,
      );
    }
    await this.assertTitleAvailable(locationId, dto.title);
    try {
      const widget = await this.db.$transaction(async (tx) => {
        const created = await tx.bookingWidget.create({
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
        await this.record(
          tx,
          BookingWidgetCreated,
          { widgetId: created.id },
          AuditEvent.BOOKING_WIDGET_CREATED,
          null,
          created,
          actor,
        );
        return created;
      });
      this.logger.log(
        `booking widget created: id=${widget.id} locationId=${locationId}`,
      );
      return widget;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        ErrorCode.BOOKING_WIDGET_TITLE_EXISTS,
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
      );
    }
  }

  async update(
    locationId: string,
    widgetId: string,
    dto: SaveBookingWidgetDto,
    actor: AuditActor,
  ): Promise<BookingWidget> {
    const old = await this.findInLocation(locationId, widgetId);
    if (old.status !== dto.status) {
      await this.publishService.assertTransition(
        locationId,
        old.status,
        dto.status,
      );
    }
    await this.assertTitleAvailable(locationId, dto.title, widgetId);
    try {
      const widget = await this.db.$transaction(async (tx) => {
        const saved = await tx.bookingWidget.update({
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
        await this.record(
          tx,
          BookingWidgetUpdated,
          { widgetId },
          AuditEvent.BOOKING_WIDGET_UPDATED,
          old,
          saved,
          actor,
        );
        return saved;
      });
      this.logger.log(
        `booking widget updated: id=${widgetId} locationId=${locationId}`,
      );
      return widget;
    } catch (error: unknown) {
      rethrowPrisma(
        error,
        ErrorCode.BOOKING_WIDGET_TITLE_EXISTS,
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
      );
    }
  }

  async changeStatus(
    locationId: string,
    widgetId: string,
    status: BookingChannelStatus,
    actor: AuditActor,
  ): Promise<BookingWidget> {
    const widget = await this.findInLocation(locationId, widgetId);
    await this.publishService.assertTransition(
      locationId,
      widget.status,
      status,
    );
    const updated = await this.db.$transaction(async (tx) => {
      const saved = await tx.bookingWidget.update({
        where: { id: widgetId },
        data: { status, publishedAt: publishedAtFor(status) },
      });
      await this.record(
        tx,
        BookingWidgetStatusChanged,
        { widgetId, status },
        AuditEvent.BOOKING_WIDGET_STATUS_CHANGED,
        widget,
        saved,
        actor,
      );
      return saved;
    });
    this.logger.log(
      `booking widget status: id=${widgetId} locationId=${locationId} status=${status}`,
    );
    return updated;
  }

  async delete(
    locationId: string,
    widgetId: string,
    actor: AuditActor,
  ): Promise<void> {
    const old = await this.findInLocation(locationId, widgetId);
    await this.db.$transaction(async (tx) => {
      await tx.bookingWidget.delete({ where: { id: widgetId } });
      await this.record(
        tx,
        BookingWidgetDeleted,
        { widgetId },
        AuditEvent.BOOKING_WIDGET_DELETED,
        old,
        null,
        actor,
      );
    });
    this.logger.log(
      `booking widget deleted: id=${widgetId} locationId=${locationId}`,
    );
  }

  async getPublished(widgetId: string): Promise<BookingWidget> {
    const widget = await this.db.bookingWidget.findFirst({
      where: {
        id: widgetId,
        status: BookingChannelStatus.PUBLISHED,
        location: ACTIVE_LOCATION_WHERE,
      },
    });
    if (!widget)
      throw new AppException(
        ErrorCode.BOOKING_WIDGET_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return widget;
  }

  async recordInitialization(
    widgetId: string,
    url: string | null,
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      // Serialize writes per widget so concurrent initializations retain exactly ten entries.
      const widgets = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "BookingWidget" WHERE "id" = ${widgetId} FOR UPDATE
      `;
      if (widgets.length === 0) return;
      await tx.bookingWidgetInitialization.create({
        data: { widgetId, url, createdAt: new Date() },
      });
      const retained = await tx.bookingWidgetInitialization.findMany({
        where: { widgetId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
        select: { id: true },
      });
      await tx.bookingWidgetInitialization.deleteMany({
        where: { widgetId, id: { notIn: retained.map((item) => item.id) } },
      });
    });
  }

  private async assertTitleAvailable(
    locationId: string,
    title: string,
    widgetId?: string,
  ): Promise<void> {
    const existing = await this.db.bookingWidget.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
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
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    eventType: AuditEvent,
    before: BookingWidget | null,
    after: BookingWidget | null,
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
      'placement',
      'trigger',
      'buttonPosition',
      'buttonAppearance',
    ] as const satisfies readonly (keyof BookingWidget)[];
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
