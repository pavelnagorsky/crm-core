import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Location, LocationFeature, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { isUniqueViolationOf } from '../../../shared/database/errors/unique-violation.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { resolveLocationLocale } from '../../../shared/geo/resolve-location-locale.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { UsageResource } from '../../billing/enums/usage-resource.enum.js';
import { BookingDeletionPolicyService } from '../../bookings/deletion-policy/services/booking-deletion-policy.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { GroupSessionOccupancyService } from '../../group-sessions/services/read/group-session-occupancy.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { LOCATION_AUDIT_FIELDS } from '../fields/location.fields.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import {
  LOCATION_SETTINGS_CACHE,
  LOCATION_SETTINGS_SELECT,
} from '../cache/location-settings.cache.js';
import {
  LocationCreated,
  LocationDeleted,
  LocationPriceRoundingUpdated,
  LocationUpdated,
} from '../events/location.events.js';
import { CreateLocationDto } from '../dto/create-location.dto.js';
import { UpdateLocationDto } from '../dto/update-location.dto.js';
import { LocationPublicProfile } from '../interfaces/location-public-profile.interface.js';
import { LocationHoursService } from '../hours/services/location-hours.service.js';
import { PaymentTracking } from '../interfaces/payment-tracking.interface.js';
import {
  isReservedLocationBookingSlug,
  locationBookingSlugCandidates,
  pickLocationBookingSlug,
} from '../rules/location-booking-slug.js';
import { paymentTrackingPatch } from '../rules/payment-tracking-switch.js';
import { newLocationFeatures } from '../rules/business-type.rules.js';
import {
  featureChanges,
  validateFeatures,
} from '../rules/location-features.rules.js';

type LocationOrigin = Pick<Location, 'countryCode' | 'timezone'>;

import { LocationTerms } from '../terms/interfaces/location-terms.interface.js';
import { locationTerms } from '../terms/rules/location-terms.rules.js';

/** Whose booking lines keep a feature on; GROUPS is kept on by upcoming sessions. */
const BOOKED_KIND: Partial<Record<LocationFeature, StaffKind>> = {
  [LocationFeature.PEOPLE]: StaffKind.PERSON,
  [LocationFeature.RESOURCES]: StaffKind.RESOURCE,
};

@Injectable()
export class LocationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brandService: BrandService,
    private readonly bookingDeletionPolicy: BookingDeletionPolicyService,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
    private readonly billing: BillingFacade,
    private readonly hours: LocationHoursService,
    private readonly groupSessions: GroupSessionOccupancyService,
  ) {}

  async create(
    brandId: string,
    dto: CreateLocationDto,
    actor: AuditActor,
  ): Promise<Location> {
    const locale = resolveLocationLocale(dto);
    await this.brandService.findById(brandId);
    const location = await this.db.$transaction(async (tx) => {
      await this.billing.assertUsageIncreaseAllowed(
        brandId,
        UsageResource.LOCATION,
        () => this.countActive(brandId, tx),
        tx,
      );
      const bookingSlug = await this.freeBookingSlug(tx, brandId, dto.name);
      const created = await tx.location.create({
        data: {
          ...dto,
          ...locale,
          features: newLocationFeatures(dto.features, dto.businessType),
          brandId,
          bookingSlug,
        },
      });
      await this.claimBookingSlug(tx, created, null);
      await this.publisher.publish(tx, LocationCreated, {
        brandId,
        locationId: created.id,
        actor,
        subject: { type: AuditEntity.LOCATION, id: created.id },
        data: { locationId: created.id },
        audit: {
          entityType: AuditEntity.LOCATION,
          entityId: created.id,
          eventType: AuditEvent.LOCATION_CREATED,
          actionType: AuditActionType.CREATE,
          payload: { name: created.name },
        },
      });
      return created;
    });
    await this.cache.invalidate(CacheDependency.brandAccess(brandId));
    return location;
  }

  /** The booking address of the first location of a new brand: no address of the brand is taken yet. */
  firstBookingSlug(name: string): string {
    return pickLocationBookingSlug(name, new Set(), () =>
      randomBytes(3).toString('hex'),
    );
  }

  /**
   * The first free address of the brand for a branch named `name`. The lock holds the brand's
   * addresses still while the branch is written; deleted branches keep theirs.
   */
  private async freeBookingSlug(
    tx: Prisma.TransactionClient,
    brandId: string,
    name: string,
  ): Promise<string> {
    await AdvisoryLock.xact(tx, 'location-booking-slug', brandId);
    const rows = await tx.location.findMany({
      where: {
        brandId,
        bookingSlug: { in: locationBookingSlugCandidates(name) },
      },
      select: { bookingSlug: true },
    });
    return pickLocationBookingSlug(
      name,
      new Set(rows.map((row) => row.bookingSlug)),
      () => randomBytes(3).toString('hex'),
    );
  }

  /**
   * The location a former branch address of the brand leads to (docs/booking-network-api.md, 4.6);
   * null when no location left this address or another one took it again.
   */
  async findIdByFormerBookingSlug(
    brandId: string,
    slug: string,
  ): Promise<string | null> {
    const row = await this.db.locationBookingSlugRedirect.findUnique({
      where: { brandId_oldSlug: { brandId, oldSlug: slug } },
      select: { locationId: true },
    });
    return row?.locationId ?? null;
  }

  /**
   * Called once the row holds its address: a former address of another location that is now this
   * one's is dropped (the new owner wins, also when the location takes its own former address back),
   * and the address it left leads to it. Rows point at the location, so renames never chain.
   */
  private async claimBookingSlug(
    tx: Prisma.TransactionClient,
    location: Pick<Location, 'id' | 'brandId' | 'bookingSlug'>,
    left: string | null,
  ): Promise<void> {
    const { id, brandId, bookingSlug } = location;
    await tx.locationBookingSlugRedirect.deleteMany({
      where: { brandId, oldSlug: bookingSlug },
    });
    if (left === null || left === bookingSlug) return;
    await tx.locationBookingSlugRedirect.upsert({
      where: { brandId_oldSlug: { brandId, oldSlug: left } },
      create: { brandId, oldSlug: left, locationId: id },
      update: { locationId: id, createdAt: new Date() },
    });
  }

  /** Billing usage: non-deleted locations of the brand. */
  countActive(
    brandId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<number> {
    return tx.location.count({ where: { brandId, ...ACTIVE_LOCATION_WHERE } });
  }

  async countActiveByBrands(brandIds: string[]): Promise<Map<string, number>> {
    if (!brandIds.length) return new Map();
    const rows = await this.db.location.groupBy({
      by: ['brandId'],
      where: { brandId: { in: brandIds }, ...ACTIVE_LOCATION_WHERE },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.brandId, r._count._all]));
  }

  /**
   * Billing origin: country and timezone of the oldest active location, else of any
   * location; brands without locations are absent.
   */
  async findBillingOrigins(
    brandIds: string[],
  ): Promise<Map<string, LocationOrigin>> {
    if (!brandIds.length) return new Map();
    const rows = await this.db.location.findMany({
      where: { brandId: { in: brandIds } },
      select: {
        brandId: true,
        countryCode: true,
        timezone: true,
        deletedAt: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const origins = new Map<string, LocationOrigin>();
    const pick = (active: boolean) => {
      for (const row of rows)
        if ((row.deletedAt === null) === active && !origins.has(row.brandId))
          origins.set(row.brandId, {
            countryCode: row.countryCode,
            timezone: row.timezone,
          });
    };
    pick(true);
    pick(false);
    return origins;
  }

  /** The active locations among `locationIds`; unknown and deleted ones are absent. */
  async findActiveByIds(locationIds: readonly string[]): Promise<Location[]> {
    if (locationIds.length === 0) return [];
    return this.db.location.findMany({
      where: {
        id: { in: [...new Set(locationIds)] },
        ...ACTIVE_LOCATION_WHERE,
      },
    });
  }

  /** Time zones where an active location works. */
  async activeTimezones(): Promise<string[]> {
    const rows = await this.db.location.findMany({
      where: ACTIVE_LOCATION_WHERE,
      distinct: ['timezone'],
      select: { timezone: true },
    });
    return rows.map((row) => row.timezone);
  }

  /** The active locations of the time zones. */
  async listInTimezones(
    timezones: readonly string[],
  ): Promise<Pick<Location, 'id' | 'brandId' | 'timezone'>[]> {
    if (timezones.length === 0) return [];
    return this.db.location.findMany({
      where: { timezone: { in: [...timezones] }, ...ACTIVE_LOCATION_WHERE },
      orderBy: { createdAt: 'asc' },
      select: { id: true, brandId: true, timezone: true },
    });
  }

  /** Features of the active locations among `locationIds`; unknown and deleted ones are absent. */
  async findFeatures(
    locationIds: readonly string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, LocationFeature[]>> {
    if (locationIds.length === 0) return new Map();
    const rows = await db.location.findMany({
      where: {
        id: { in: [...new Set(locationIds)] },
        ...ACTIVE_LOCATION_WHERE,
      },
      select: { id: true, features: true },
    });
    return new Map(rows.map((row) => [row.id, row.features]));
  }

  /** 409 LOCATION_FEATURE_DISABLED when the location works without the feature. */
  async assertFeature(
    locationId: string,
    feature: LocationFeature,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const features = await this.findFeatures([locationId], tx);
    if (!features.get(locationId)?.includes(feature))
      throw new AppException(
        ErrorCode.LOCATION_FEATURE_DISABLED,
        HttpStatus.CONFLICT,
      );
  }

  async listByBrand(
    brandId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<Location[]> {
    return db.location.findMany({
      where: { brandId, ...ACTIVE_LOCATION_WHERE },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Brands where a location was deleted or restored, or which were restored themselves, since
   * `since`: their client read model counts other visits now.
   */
  async brandIdsWithLocationsChangedSince(since: Date): Promise<string[]> {
    const rows = await this.db.location.findMany({
      where: {
        brand: { deletedAt: null },
        OR: [
          { deletedAt: { gte: since } },
          { restoredAt: { gte: since } },
          { brand: { restoredAt: { gte: since } } },
        ],
      },
      select: { brandId: true },
      distinct: ['brandId'],
    });
    return rows.map((row) => row.brandId);
  }

  /** Currency of the active locations used to reconcile a client's money documents. */
  async currenciesFor(
    locationIds: readonly string[],
    tx: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, string>> {
    if (locationIds.length === 0) return new Map();
    const rows = await tx.location.findMany({
      where: {
        id: { in: [...new Set(locationIds)] },
        ...ACTIVE_LOCATION_WHERE,
      },
      select: { id: true, currency: true },
    });
    return new Map(rows.map((row) => [row.id, row.currency]));
  }

  async findById(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Location> {
    const location = await (tx ?? this.db).location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
    });
    if (!location) throw new NotFoundException('Location not found');
    return location;
  }

  async findPublicProfile(locationId: string): Promise<LocationPublicProfile> {
    const location = await this.findWithBrand(locationId);
    const today = TimeUtils.zonedDateStr(new Date(), location.timezone);
    const hours = await this.hours.publicHours(
      locationId,
      today,
      TimeUtils.addDaysStr(
        today,
        Math.max(1, location.advanceBookingWindowDays) - 1,
      ),
    );
    return { ...location, hours };
  }

  /** The settings of the location with the public profile of its brand; `tx` as in getBookingSettings. */
  async findWithBrand(locationId: string, tx?: Prisma.TransactionClient) {
    const location = await this.getBookingSettings(locationId, tx);
    const brand = await this.brandService.findPublicProfile(
      location.brandId,
      tx,
    );
    return { ...location, brand };
  }

  /**
   * Cached. Inside a transaction pass `tx`: it reads the row in it, so a write never waits for a
   * second connection of the pool when the cache is empty (docs/companies-groups-tech.md, 10).
   */
  getBookingSettings(locationId: string, tx?: Prisma.TransactionClient) {
    if (tx) return this.loadBookingSettings(locationId, tx);
    return this.cache.getOrLoad(LOCATION_SETTINGS_CACHE, { locationId }, () =>
      this.loadBookingSettings(locationId),
    );
  }

  /**
   * Payment tracking of an active location, read from the database: it gates payment writes,
   * so a stale cache of another replica must not decide. 404 for an unknown location.
   */
  async getPaymentTracking(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<PaymentTracking> {
    const location = await db.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { paymentTrackingMode: true, paymentTrackingSince: true },
    });
    if (!location) throw new NotFoundException('Location not found');
    return {
      mode: location.paymentTrackingMode,
      since: location.paymentTrackingSince,
    };
  }

  /**
   * The booking window and the waitlist cutoff read in the caller's transaction: a write holding
   * row locks never waits for a second connection of the pool (docs/companies-groups-tech.md, 10).
   */
  bookingWindowIn(tx: Prisma.TransactionClient, locationId: string) {
    return tx.location.findUniqueOrThrow({
      where: { id: locationId },
      select: {
        timezone: true,
        minimumBookingNoticeMinutes: true,
        advanceBookingWindowDays: true,
        waitlistCutoffMinutes: true,
      },
    });
  }

  private async loadBookingSettings(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ) {
    const location = await db.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: LOCATION_SETTINGS_SELECT,
    });
    if (!location) throw new NotFoundException('Location not found');
    return location;
  }

  async update(
    locationId: string,
    dto: UpdateLocationDto,
    rawBody: Record<string, unknown>,
    actor: AuditActor,
  ): Promise<Location> {
    this.assertAnchorsUntouched(rawBody);
    const old = await this.findById(locationId);
    const { paymentTrackingMode, features, ...fields } = dto;
    if (fields.bookingSlug && isReservedLocationBookingSlug(fields.bookingSlug))
      throw new AppException(
        ErrorCode.LOCATION_BOOKING_SLUG_RESERVED,
        HttpStatus.BAD_REQUEST,
      );
    const updated = await this.saveUpdate(
      locationId,
      fields,
      old,
      { paymentTrackingMode, features: features && validateFeatures(features) },
      actor,
    );
    await this.cache.invalidate(CacheDependency.locationSettings(locationId));
    await this.cache.invalidate(CacheDependency.staffSchedule(locationId));
    return updated;
  }

  /** The update and LOCATION_UPDATED in one transaction; 409 LOCATION_BOOKING_SLUG_TAKEN on a taken address. */
  private async saveUpdate(
    locationId: string,
    fields: Omit<UpdateLocationDto, 'paymentTrackingMode' | 'features'>,
    old: Location,
    {
      paymentTrackingMode,
      features,
    }: Pick<UpdateLocationDto, 'paymentTrackingMode' | 'features'>,
    actor: AuditActor,
  ): Promise<Location> {
    try {
      return await this.db.$transaction(async (tx) => {
        const before = features
          ? await this.lockFeatures(tx, locationId, features)
          : null;
        const saved = await tx.location.update({
          where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
          data: {
            ...fields,
            ...(features && { features }),
            ...paymentTrackingPatch(
              old.paymentTrackingMode,
              paymentTrackingMode,
              new Date(),
            ),
          },
        });
        await this.claimBookingSlug(tx, saved, old.bookingSlug);
        await this.publishUpdated(tx, locationId, old, saved, actor);
        if (before) await this.publishFeatureChanges(tx, saved, before, actor);
        return saved;
      });
    } catch (error) {
      if (
        isUniqueViolationOf(
          error,
          'bookingSlug',
          'Location_brandId_bookingSlug_key',
        )
      )
        throw new AppException(
          ErrorCode.LOCATION_BOOKING_SLUG_TAKEN,
          HttpStatus.CONFLICT,
        );
      throw error;
    }
  }

  /**
   * The location row FOR UPDATE, the only lock of this transaction: booking creation holds the row FOR SHARE, so no
   * booking is created between the check and the switch. 409 LOCATION_FEATURE_IN_USE with `{ feature, count }` when a feature to turn
   * off still has upcoming bookings or group sessions. Returns the features before the change.
   */
  private async lockFeatures(
    tx: Prisma.TransactionClient,
    locationId: string,
    next: readonly LocationFeature[],
  ): Promise<LocationFeature[]> {
    const rows = await tx.$queryRaw<Pick<Location, 'features'>[]>`
      SELECT "features" FROM "Location"
      WHERE "id" = ${locationId} AND "deletedAt" IS NULL
      FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Location not found');
    const before = rows[0].features;
    for (const feature of featureChanges(before, next).disabled) {
      const staffKind = BOOKED_KIND[feature];
      const count = staffKind
        ? await this.bookingDeletionPolicy.countUpcomingBookings(
            locationId,
            staffKind,
            tx,
          )
        : await this.groupSessions.countUpcoming(locationId, tx);
      if (count > 0)
        throw new AppException(
          ErrorCode.LOCATION_FEATURE_IN_USE,
          HttpStatus.CONFLICT,
          { feature, count },
        );
    }
    return before;
  }

  /** «Возможность включена / выключена»: one audit event per switched feature. */
  private async publishFeatureChanges(
    tx: Prisma.TransactionClient,
    saved: Location,
    before: readonly LocationFeature[],
    actor: AuditActor,
  ): Promise<void> {
    const { enabled, disabled } = featureChanges(before, saved.features);
    const switched = [
      ...enabled.map((feature) => ({ feature, on: true })),
      ...disabled.map((feature) => ({ feature, on: false })),
    ];
    for (const { feature, on } of switched)
      await this.publisher.publish(tx, LocationUpdated, {
        brandId: saved.brandId,
        locationId: saved.id,
        actor,
        subject: { type: AuditEntity.LOCATION, id: saved.id },
        data: { locationId: saved.id },
        audit: {
          entityType: AuditEntity.LOCATION,
          entityId: saved.id,
          eventType: on
            ? AuditEvent.LOCATION_FEATURE_ENABLED
            : AuditEvent.LOCATION_FEATURE_DISABLED,
          actionType: AuditActionType.MODIFY,
          payload: { feature },
        },
      });
  }

  /**
   * Step the surcharged prices of the location round to, read from the database: the price
   * snapshot is built from it, so a stale cache of another replica must not decide.
   */
  async findPriceRoundingStep(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<Prisma.Decimal> {
    const location = await db.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { priceRoundingStep: true },
    });
    if (!location) throw new NotFoundException('Location not found');
    return location.priceRoundingStep;
  }

  /** Sets the rounding step and drops the cached prices; PRICE_ROUNDING_UPDATED when it changed. */
  async updatePriceRoundingStep(
    locationId: string,
    priceRoundingStep: string,
    actor: AuditActor,
  ): Promise<Location> {
    const old = await this.findById(locationId);
    const updated = await this.db.$transaction(async (tx) => {
      const saved = await tx.location.update({
        where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
        data: { priceRoundingStep },
      });
      const changes = diffFields(old, saved, LOCATION_AUDIT_FIELDS);
      if (changes.length > 0)
        await this.publisher.publish(tx, LocationPriceRoundingUpdated, {
          brandId: saved.brandId,
          locationId,
          actor,
          subject: { type: AuditEntity.LOCATION, id: locationId },
          data: { locationId },
          audit: {
            entityType: AuditEntity.LOCATION,
            entityId: locationId,
            eventType: AuditEvent.PRICE_ROUNDING_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: { changes },
          },
        });
      return saved;
    });
    await this.cache.invalidate(CacheDependency.pricing(locationId));
    return updated;
  }

  /** 400 LOCATION_ANCHORS_IMMUTABLE when the body names country, currency or timezone. */
  private assertAnchorsUntouched(rawBody: Record<string, unknown>): void {
    if (
      'countryCode' in rawBody ||
      'currency' in rawBody ||
      'timezone' in rawBody
    )
      throw new AppException(
        ErrorCode.LOCATION_ANCHORS_IMMUTABLE,
        HttpStatus.BAD_REQUEST,
      );
  }

  /** LOCATION_UPDATED with the changed audited fields, in the transaction of the change; nothing when none changed. */
  private async publishUpdated(
    tx: Prisma.TransactionClient,
    locationId: string,
    old: Location,
    updated: Location,
    actor: AuditActor,
  ): Promise<void> {
    const changes = diffFields(old, updated, LOCATION_AUDIT_FIELDS);
    if (changes.length === 0) return;
    await this.publisher.publish(tx, LocationUpdated, {
      brandId: updated.brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.LOCATION, id: locationId },
      data: { locationId },
      audit: {
        entityType: AuditEntity.LOCATION,
        entityId: locationId,
        eventType: AuditEvent.LOCATION_UPDATED,
        actionType: AuditActionType.MODIFY,
        payload: { changes },
      },
    });
  }

  async delete(locationId: string, actor: AuditActor): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.location.updateMany({
        where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
        data: { deletedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException('Location not found');
      await this.bookingDeletionPolicy.assertLocationDeletionAllowed(
        locationId,
        tx,
      );
      const location = await tx.location.findUniqueOrThrow({
        where: { id: locationId },
      });
      await this.publisher.publish(tx, LocationDeleted, {
        brandId: location.brandId,
        locationId,
        actor,
        subject: { type: AuditEntity.LOCATION, id: locationId },
        data: { locationId },
        audit: {
          entityType: AuditEntity.LOCATION,
          entityId: locationId,
          eventType: AuditEvent.LOCATION_DELETED,
          actionType: AuditActionType.DELETE,
          payload: { name: location.name },
        },
      });
    });
    await this.cache.invalidate(CacheDependency.locationLifecycle(locationId));
  }

  async acquireActiveOperationLock(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const location = await tx.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { brandId: true },
    });
    if (
      !location ||
      !(await this.brandService.acquireActiveOperationLock(
        location.brandId,
        tx,
      ))
    ) {
      return false;
    }
    const rows = await tx.$queryRaw<Pick<Location, 'id'>[]>`
      SELECT "id" FROM "Location"
      WHERE "id" = ${locationId} AND "deletedAt" IS NULL
      FOR SHARE
    `;
    return rows.length > 0;
  }

  /**
   * The active location (FOR SHARE) for a booking write: only an edit of the location waits
   * for it. 404 BOOKING_BUSINESS_NOT_FOUND when the location or its brand is closed.
   */
  async lockActive(
    tx: Prisma.TransactionClient,
    locationId: string,
  ): Promise<void> {
    if (!(await this.acquireActiveOperationLock(locationId, tx)))
      throw new AppException(
        ErrorCode.BOOKING_BUSINESS_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
  }

  async getAutomaticProcessingCutoffs(
    locationIds: string[],
  ): Promise<Map<string, Date | null>> {
    if (locationIds.length === 0) return new Map();
    const rows = await this.db.location.findMany({
      where: { id: { in: locationIds }, ...ACTIVE_LOCATION_WHERE },
      select: {
        id: true,
        restoredAt: true,
        brand: { select: { restoredAt: true } },
      },
    });
    return new Map(
      rows.map((row) => {
        const dates = [row.restoredAt, row.brand.restoredAt].filter(
          (date): date is Date => date !== null,
        );
        return [
          row.id,
          dates.length
            ? new Date(Math.max(...dates.map((date) => date.getTime())))
            : null,
        ];
      }),
    );
  }

  async getLocale(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<{ timezone: string; currency: string }> {
    const location = await db.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { timezone: true, currency: true },
    });
    if (!location) throw new NotFoundException('Location not found');
    return location;
  }

  /** Words for the people and the resources of the location. */
  async getTerms(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<LocationTerms> {
    const location = await db.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { businessType: true, personTerm: true, resourceTerm: true },
    });
    if (!location) throw new NotFoundException('Location not found');
    return locationTerms(location);
  }

  /** Names by id, deleted locations included (admin history). */
  async findNames(locationIds: string[]): Promise<Map<string, string>> {
    if (!locationIds.length) return new Map();
    const rows = await this.db.location.findMany({
      where: { id: { in: [...new Set(locationIds)] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  async getLocalesByIds(
    locationIds: string[],
    db: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, { timezone: string; currency: string }>> {
    if (locationIds.length === 0) return new Map();
    const rows = await db.location.findMany({
      where: { id: { in: locationIds }, ...ACTIVE_LOCATION_WHERE },
      select: { id: true, timezone: true, currency: true },
    });
    return new Map(
      rows.map((row) => [
        row.id,
        { timezone: row.timezone, currency: row.currency },
      ]),
    );
  }
}
