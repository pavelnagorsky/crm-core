import {
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ServiceStatus,
  Staff,
  StaffKind,
  StaffShift,
  StaffStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { UsageResource } from '../../billing/enums/usage-resource.enum.js';
import { PrismaErrorCode } from '../../../shared/database/prisma-error-codes.js';
import { enumOrder } from '../../../shared/database/enum-order.js';
import { keysetWhere } from '../../../shared/database/keyset-where.js';
import { stableOrderBy } from '../../../shared/database/stable-order-by.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { sanitizeRichHtml } from '../../../shared/html/sanitize-rich-html.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { STAFF_AUDIT_FIELDS } from '../fields/staff.fields.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  StaffCreated,
  StaffDeleted,
  StaffShiftsUpdated,
  StaffStatusChanged,
  StaffUpdated,
} from '../events/staff.events.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import { withTransactionRetry } from '../../../shared/database/transaction-retry.js';
import { LocationService } from '../../location/services/location.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  STAFF_BOOKING_DIRECTORY_CACHE,
  STAFF_BOOKING_SELECT,
} from '../cache/staff-booking-directory.cache.js';
import { STAFF_SCHEDULE_CACHE } from '../cache/staff-schedule.cache.js';
import { ChangeStaffStatusDto } from '../dto/change-staff-status.dto.js';
import { CreateStaffDto } from '../dto/create-staff.dto.js';
import { GetShiftsRequestDto } from '../dto/get-shifts-request.dto.js';
import { ReplaceShiftsRequestDto } from '../dto/replace-shifts-request.dto.js';
import { StaffFilterDto } from '../dto/staff-filter.dto.js';
import { StaffSearchRequestDto } from '../dto/staff-search-request.dto.js';
import { StaffStatusCountResponseDto } from '../dto/staff-status-count-response.dto.js';
import { UpdateStaffDto } from '../dto/update-staff.dto.js';
import { StaffSearchOrderBy } from '../enums/staff-search-order-by.enum.js';
import { normalizeStaffName } from '../rules/staff-name.rules.js';
import { assertKindFields } from '../rules/staff-kind.rules.js';
import {
  numberedResourceNames,
  splitNumberedName,
} from '../rules/resource-names.rules.js';
import { scopeOfKind, staffScopeWhere } from '../rules/staff-scope.rules.js';
import { StaffScope } from '../enums/staff-scope.enum.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { mapPerformerKindMismatch } from '../rules/performer-kind-mismatch.rules.js';
import {
  hasNoShiftsThisWeek,
  scheduleEndsOn,
  shiftsRemovedFromDay,
  weekStartDay,
} from '../rules/staff-schedule-ending.rules.js';
import { BookingStaff } from '../interfaces/booking-staff.interface.js';
import { StaffListFlags } from '../interfaces/staff-list-flags.interface.js';
import { StaffServiceSetup } from '../interfaces/staff-service-setup.interface.js';
import { StaffPricingProfile } from '../interfaces/staff-pricing-profile.interface.js';
import { StaffNameMatch } from '../interfaces/staff-name-match.interface.js';
import { StaffAssignmentRow } from '../interfaces/staff-assignment-row.interface.js';
import { StaffPersonalPriceRow } from '../interfaces/staff-personal-price-row.interface.js';
import { StaffServicePriceRow } from '../interfaces/staff-service-price-row.interface.js';
import { StaffServicePrices } from '../interfaces/staff-service-prices.interface.js';
import { StaffScheduleSnapshot } from '../interfaces/staff-schedule-snapshot.interface.js';
import { StaffWithAvatar } from '../interfaces/staff-with-avatar.interface.js';
import { StaffWithServiceCount } from '../interfaces/staff-with-service-count.interface.js';
import { StaffSetupFacts } from '../interfaces/staff-setup-facts.interface.js';
import { ReplaceStaffShiftsRequestDto } from '../dto/replace-staff-shifts-request.dto.js';

const STAFF_DESCRIPTION_MAX_LENGTH = 2_000;

const staffViewInclude = {
  avatarFile: true,
  _count: { select: { staffServices: true } },
  staffServices: { select: { serviceId: true } },
} satisfies Prisma.StaffInclude;

@Injectable()
export class StaffService {
  async createInitialOwner(
    locationId: string,
    userId: string,
    serviceIds: readonly string[],
    tx: Prisma.TransactionClient,
  ): Promise<Staff> {
    const user = await this.users.findById(userId, tx);
    const name =
      [user.firstName, user.lastName].filter(Boolean).join(' ') ||
      user.email ||
      'Owner';
    return tx.staff.create({
      data: {
        locationId,
        kind: StaffKind.PERSON,
        userId,
        name,
        phone: user.phone,
        email: user.email,
        staffServices: {
          create: serviceIds.map((serviceId) => ({ serviceId })),
        },
      },
    });
  }

  async resolveInvitationProfile(
    locationId: string,
    staffId: string,
    tx: Prisma.TransactionClient,
  ) {
    const staff = await tx.staff.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        id: staffId,
        locationId,
        status: 'ACTIVE',
      },
    });
    if (!staff)
      throw new AppException(
        ErrorCode.ACCESS_GRANT_INVALID,
        HttpStatus.CONFLICT,
      );
    if (staff.kind === StaffKind.RESOURCE)
      throw new AppException(
        ErrorCode.STAFF_RESOURCE_NO_ACCESS,
        HttpStatus.CONFLICT,
      );
    return staff;
  }

  async releaseAccessProfile(
    locationId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    await tx.staff.updateMany({
      where: { locationId, userId },
      data: { userId: null },
    });
  }

  async bindAccessProfile(
    locationId: string,
    staffId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    const staff = await this.resolveInvitationProfile(locationId, staffId, tx);
    const occupied = await tx.staff.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        userId,
        NOT: { id: staffId },
      },
    });
    if ((staff.userId && staff.userId !== userId) || occupied)
      throw new AppException(
        ErrorCode.ACCESS_GRANT_INVALID,
        HttpStatus.CONFLICT,
      );
    const result = await tx.staff.updateMany({
      where: {
        id: staffId,
        locationId,
        status: 'ACTIVE',
        OR: [{ userId: null }, { userId }],
      },
      data: { userId },
    });
    if (result.count !== 1)
      throw new AppException(
        ErrorCode.ACCESS_GRANT_INVALID,
        HttpStatus.CONFLICT,
      );
    return this.resolveInvitationProfile(locationId, staffId, tx);
  }

  accessProfilesForUser(userId: string) {
    return this.db.staff.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, userId, status: 'ACTIVE' },
    });
  }

  async resolveOwnProfile(locationId: string, userId: string): Promise<Staff> {
    const profile = await this.db.staff.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        userId,
        status: StaffStatus.ACTIVE,
      },
    });
    if (!profile)
      throw new ForbiddenException('An active staff profile is required');
    return profile;
  }
  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
    private readonly locationService: LocationService,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly cache: AppCacheService,
    private readonly billing: BillingFacade,
    private readonly catalog: ServiceCatalogFacade,
  ) {}

  /**
   * Billing seats: active cards with at least one service, people and resources alike (docs/resources-rental-tech.md,
   * 3.1). A card without services (an administrator, the owner) takes no seat.
   */
  countActiveSeats(
    brandId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<number> {
    return tx.staff.count({
      where: {
        status: StaffStatus.ACTIVE,
        staffServices: { some: {} },
        location: { ...ACTIVE_LOCATION_WHERE, brandId },
      },
    });
  }

  async setupFacts(
    locationId: string,
    today: string,
  ): Promise<StaffSetupFacts> {
    const active = {
      locationId,
      location: ACTIVE_LOCATION_WHERE,
      status: StaffStatus.ACTIVE,
    };
    const [activeCount, withServicesCount, withPhotoCount, lastShift] =
      await Promise.all([
        this.db.staff.count({ where: active }),
        this.db.staff.count({
          where: {
            ...active,
            staffServices: {
              some: { service: { status: ServiceStatus.ACTIVE } },
            },
          },
        }),
        this.db.staff.count({
          where: { ...active, avatarFileId: { not: null } },
        }),
        this.db.staffShift.findFirst({
          where: { staff: active, date: { gte: TimeUtils.dateOnly(today) } },
          orderBy: { date: 'desc' },
          select: { date: true },
        }),
      ]);
    return {
      activeCount,
      withServicesCount,
      withPhotoCount,
      lastShiftDate: lastShift ? TimeUtils.dateOnlyStr(lastShift.date) : null,
    };
  }

  /**
   * The locations with an active staff member's shift on or after the location's own today
   * (`todayByLocation`: location id -> its date string).
   */
  async locationIdsWithShiftsFrom(
    todayByLocation: ReadonlyMap<string, string>,
  ): Promise<Set<string>> {
    if (todayByLocation.size === 0) return new Set();
    const rows = await this.db.staff.findMany({
      where: {
        locationId: { in: [...todayByLocation.keys()] },
        location: ACTIVE_LOCATION_WHERE,
        status: StaffStatus.ACTIVE,
        OR: [...todayByLocation].map(([locationId, today]) => ({
          locationId,
          shifts: { some: { date: { gte: TimeUtils.dateOnly(today) } } },
        })),
      },
      distinct: ['locationId'],
      select: { locationId: true },
    });
    return new Set(rows.map((row) => row.locationId));
  }

  async endingSchedules(
    locationId: string,
    today: string,
    days: number,
  ): Promise<number> {
    const end = TimeUtils.addDaysStr(today, days);
    const staff = await this.db.staff.findMany({
      where: {
        locationId,
        location: ACTIVE_LOCATION_WHERE,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.PEOPLE),
        staffServices: { some: { service: { status: ServiceStatus.ACTIVE } } },
      },
      select: {
        shifts: {
          orderBy: { date: 'desc' },
          take: 1,
          select: { date: true },
        },
      },
    });
    return staff.filter((member) => {
      const lastShift = member.shifts[0]?.date;
      if (!lastShift) return false;
      const date = TimeUtils.dateOnlyStr(lastShift);
      return date >= today && date <= end;
    }).length;
  }

  /** Seats of several brands at once (admin lists); brands without staff are absent. */
  async countActiveSeatsByBrands(
    brandIds: string[],
  ): Promise<Map<string, number>> {
    if (!brandIds.length) return new Map();
    const rows = await this.db.staff.findMany({
      where: {
        status: StaffStatus.ACTIVE,
        staffServices: { some: {} },
        location: { ...ACTIVE_LOCATION_WHERE, brandId: { in: brandIds } },
      },
      select: { location: { select: { brandId: true } } },
    });
    const counts = new Map<string, number>();
    for (const row of rows)
      counts.set(
        row.location.brandId,
        (counts.get(row.location.brandId) ?? 0) + 1,
      );
    return counts;
  }

  /** PLAN_STAFF_LIMIT_REACHED unless `added` more cards with services fit the plan. */
  private assertSeatsAvailable(
    brandId: string,
    tx: Prisma.TransactionClient,
    added = 1,
  ): Promise<void> {
    if (added <= 0) return Promise.resolve();
    return this.billing.assertUsageIncreaseAllowed(
      brandId,
      UsageResource.STAFF,
      async () => (await this.countActiveSeats(brandId, tx)) + added - 1,
      tx,
    );
  }

  listInLocation(
    locationId: string,
    scope: StaffScope,
  ): Promise<StaffWithAvatar[]> {
    return this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        ...staffScopeWhere(scope),
      },
      orderBy: { name: 'asc' },
      include: { avatarFile: true },
    });
  }

  resolveForProductSale(
    locationId: string,
    staffIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Staff[]> {
    if (staffIds.length === 0) return Promise.resolve([]);
    return (tx ?? this.db).staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        id: { in: staffIds },
        locationId,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.PEOPLE),
      },
      orderBy: { id: 'asc' },
    });
  }

  async namesByIds(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db.staff.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  /** Names of the staff of these locations by id; ids outside them are absent. */
  async namesInLocations(
    locationIds: readonly string[],
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    if (!ids.length || !locationIds.length) return new Map();
    const rows = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId: { in: [...locationIds] },
        id: { in: [...ids] },
        ...staffScopeWhere(StaffScope.PEOPLE),
      },
      select: { id: true, name: true },
    });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  /** The active staff profile of the user at the location; null when there is none. */
  findActiveProfile(locationId: string, userId: string): Promise<Staff | null> {
    return this.db.staff.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        userId,
        status: StaffStatus.ACTIVE,
      },
    });
  }

  /**
   * Active staff of the location whose name matches each given name, ignoring case, `ё` and
   * extra spaces. Keys are the names as given; several matches mean the name is ambiguous.
   */
  async matchActiveByNames(
    locationId: string,
    names: readonly string[],
  ): Promise<Map<string, StaffNameMatch[]>> {
    if (names.length === 0) return new Map();
    const staff = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.PEOPLE),
      },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const byName = new Map<string, StaffNameMatch[]>();
    for (const member of staff) {
      const key = normalizeStaffName(member.name);
      byName.set(key, [...(byName.get(key) ?? []), member]);
    }
    return new Map(
      names.map((name) => [name, byName.get(normalizeStaffName(name)) ?? []]),
    );
  }

  async listShiftsForAvailability(
    locationId: string,
    staffIds: string[],
    from: Date,
    to: Date,
  ): Promise<StaffScheduleSnapshot['shifts']> {
    if (!staffIds.length) return [];
    if (!this.cache.enabled)
      return this.loadAvailabilityShifts(locationId, from, to, staffIds);
    const location = await this.locationService.getBookingSettings(locationId);
    const { coveredFrom, coveredTo } = this.scheduleWindow(location);
    const lastDate = TimeUtils.dateOnly(TimeUtils.dateOnlyStr(to));
    if (from < coveredFrom || lastDate > coveredTo)
      return this.loadAvailabilityShifts(locationId, from, to, staffIds);
    const snapshot = await this.cache.getOrLoad(
      STAFF_SCHEDULE_CACHE,
      { locationId, brandId: location.brandId },
      () => this.loadScheduleWindow(locationId),
    );
    if (from < snapshot.coveredFrom || lastDate > snapshot.coveredTo)
      return this.loadAvailabilityShifts(locationId, from, to, staffIds);
    const selected = new Set(staffIds);
    return snapshot.shifts.filter(
      (shift) =>
        selected.has(shift.staffId) && shift.date >= from && shift.date <= to,
    );
  }

  private scheduleWindow(location: {
    timezone: string;
    advanceBookingWindowDays: number;
  }) {
    const today = TimeUtils.zonedDateStr(new Date(), location.timezone);
    const days = Math.max(1, location.advanceBookingWindowDays);
    return {
      coveredFrom: TimeUtils.dateOnly(today),
      coveredTo: TimeUtils.dateOnly(TimeUtils.addDaysStr(today, days - 1)),
    };
  }

  private async loadScheduleWindow(
    locationId: string,
  ): Promise<StaffScheduleSnapshot> {
    const location = await this.locationService.getBookingSettings(locationId);
    const { coveredFrom, coveredTo } = this.scheduleWindow(location);
    const shifts = await this.loadAvailabilityShifts(
      locationId,
      coveredFrom,
      coveredTo,
    );
    return {
      timezone: location.timezone,
      coveredFrom,
      coveredTo,
      shifts,
    };
  }

  private loadAvailabilityShifts(
    locationId: string,
    from: Date,
    to: Date,
    staffIds?: string[],
  ): Promise<StaffScheduleSnapshot['shifts']> {
    return this.db.staffShift.findMany({
      where: {
        staff: {
          locationId,
          location: ACTIVE_LOCATION_WHERE,
          status: StaffStatus.ACTIVE,
        },
        ...(staffIds ? { staffId: { in: staffIds } } : {}),
        date: { gte: from, lte: to },
      },
      select: { staffId: true, date: true, startTime: true, endTime: true },
      orderBy: [{ date: 'asc' }, { staffId: 'asc' }],
    });
  }

  listShiftsInRange(
    locationId: string,
    from: Date,
    to: Date,
    staffIds?: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<StaffShift[]> {
    return (tx ?? this.db).staffShift.findMany({
      where: {
        staff: { location: ACTIVE_LOCATION_WHERE, locationId },
        date: { gte: from, lte: to },
        ...(staffIds?.length ? { staffId: { in: staffIds } } : {}),
      },
      orderBy: { date: 'asc' },
    });
  }

  listShiftsForStaff(
    staffIds: string[],
    from: Date,
    to: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffShift[]> {
    if (staffIds.length === 0) return Promise.resolve([]);
    return (tx ?? this.db).staffShift.findMany({
      where: {
        staff: { location: ACTIVE_LOCATION_WHERE },
        staffId: { in: staffIds },
        date: { gte: from, lte: to },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
  }

  findShiftForDate(
    staffId: string,
    date: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffShift | null> {
    return (tx ?? this.db).staffShift.findFirst({
      where: { staff: { location: ACTIVE_LOCATION_WHERE }, staffId, date },
    });
  }

  /** The public booking: active staff shown in online booking. */
  async listOnlineWithServices(locationId: string): Promise<BookingStaff[]> {
    // `!== false`: a directory cached before the flag existed has no value, meaning shown.
    return (await this.listActiveWithServices(locationId)).filter(
      (member) => member.onlineBooking !== false,
    );
  }

  async listActiveWithServices(locationId: string): Promise<BookingStaff[]> {
    const { brandId } =
      await this.locationService.getBookingSettings(locationId);
    return this.cache.getOrLoad(
      STAFF_BOOKING_DIRECTORY_CACHE,
      { brandId, locationId },
      () => this.loadBookingDirectory(locationId),
    );
  }

  /**
   * Active staff with their price level and personal prices, for the price snapshot. Always
   * read from the database: the staff directory cache does not hold prices, and the
   * snapshot is cached as a whole.
   */
  async listPricingProfiles(
    locationId: string,
  ): Promise<StaffPricingProfile[]> {
    const rows = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        priceLevelId: true,
        staffServices: {
          where: { price: { not: null } },
          orderBy: { serviceId: 'asc' },
          select: { serviceId: true, price: true },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      priceLevelId: row.priceLevelId,
      servicePrices: row.staffServices.flatMap(({ serviceId, price }) =>
        price === null ? [] : [{ serviceId, price }],
      ),
    }));
  }

  private loadBookingDirectory(locationId: string): Promise<BookingStaff[]> {
    return this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: STAFF_BOOKING_SELECT,
    });
  }

  /**
   * One person, or one or more resources at once (`count`, numbered names). A card that gets services takes a plan
   * seat. A resource without `serviceIds` gets the services of the resources before it (`defaultResourceServiceIds`).
   */
  async create(
    locationId: string,
    dto: CreateStaffDto,
    actor: AuditActor,
  ): Promise<StaffWithAvatar[]> {
    assertKindFields(dto.kind, dto);
    if (dto.kind === StaffKind.PERSON && (dto.count ?? 1) > 1)
      throw new AppException(
        ErrorCode.STAFF_RESOURCE_FIELDS,
        HttpStatus.BAD_REQUEST,
      );
    const location = await this.locationService.findById(locationId);
    // The word of the location for a resource, kept in the audit: «Пул 3, стол».
    const resourceTerm =
      dto.kind === StaffKind.RESOURCE
        ? (await this.locationService.getTerms(locationId)).resource.nom
        : null;
    const serviceIds = [
      ...new Set(
        dto.serviceIds ??
          (dto.kind === StaffKind.RESOURCE
            ? await this.defaultResourceServiceIds(locationId, dto.name)
            : []),
      ),
    ];
    const created = await this.db.$transaction(async (tx) => {
      const names =
        dto.kind === StaffKind.RESOURCE
          ? numberedResourceNames(
              dto.name,
              dto.count ?? 1,
              await this.resourceNames(locationId, tx),
            )
          : [dto.name];
      if (serviceIds.length)
        await this.assertSeatsAvailable(location.brandId, tx, names.length);
      const priceLevelId = await this.resolvePriceLevelId(
        locationId,
        dto.priceLevelId,
        tx,
      );
      const members: StaffWithAvatar[] = [];
      for (const name of names) {
        const member = await this.insertMember(tx, locationId, {
          ...dto,
          name,
          priceLevelId,
          serviceIds,
        });
        await this.publisher.publish(tx, StaffCreated, {
          locationId,
          actor,
          subject: { type: AuditEntity.STAFF, id: member.id },
          data: { staffId: member.id },
          audit: {
            entityType: AuditEntity.STAFF,
            entityId: member.id,
            eventType: AuditEvent.STAFF_CREATED,
            actionType: AuditActionType.CREATE,
            payload: {
              name: member.name,
              roleTitle: member.roleTitle,
              kind: member.kind,
              ...(resourceTerm && { resourceTerm }),
            },
          },
        });
        members.push(member);
      }
      return members;
    });
    await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    if (created[0]?.priceLevelId || serviceIds.length)
      await this.cache.invalidate(CacheDependency.pricing(locationId));
    return created;
  }

  /** The row of a new card; a service of the other kind fails the composite key (409). */
  private async insertMember(
    tx: Prisma.TransactionClient,
    locationId: string,
    dto: Omit<CreateStaffDto, 'priceLevelId' | 'serviceIds'> & {
      priceLevelId: string | null | undefined;
      serviceIds: string[];
    },
  ): Promise<StaffWithAvatar> {
    return mapPerformerKindMismatch(() =>
      tx.staff.create({
        data: {
          locationId,
          kind: dto.kind,
          name: dto.name,
          roleTitle: dto.roleTitle ?? null,
          description: this.normalizeDescription(dto.description) ?? null,
          onlineBooking: dto.onlineBooking ?? true,
          phone: dto.phone ?? null,
          email: dto.email ?? null,
          avatarFileId: dto.avatarFileId ?? null,
          employmentType: dto.employmentType ?? null,
          taxId: dto.taxId ?? null,
          employeeNumber: dto.employeeNumber ?? null,
          payoutMethod: dto.payoutMethod ?? null,
          payoutNote: dto.payoutNote ?? null,
          priceLevelId: dto.priceLevelId ?? null,
          staffServices: dto.serviceIds.length
            ? { create: dto.serviceIds.map((serviceId) => ({ serviceId })) }
            : undefined,
        },
        include: { avatarFile: true },
      }),
    );
  }

  /** Names of the resources of the location, deleted ones excluded: numbers continue after them. */
  private async resourceNames(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    const rows = await tx.staff.findMany({
      where: { locationId, ...staffScopeWhere(StaffScope.RESOURCES) },
      select: { name: true },
    });
    return rows.map((row) => row.name);
  }

  /**
   * Services of a new resource when the form sent none (docs/resources-rental-tech.md, 3.1): those of the last active
   * resource with the same name without its number («Пул 4» takes those of «Пул 3»), else of the last created
   * resource, else every active service of resources. So a pool table does not get «Русский бильярд».
   */
  private async defaultResourceServiceIds(
    locationId: string,
    name: string,
  ): Promise<string[]> {
    const resources = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.RESOURCES),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { name: true, staffServices: { select: { serviceId: true } } },
    });
    const base = splitNumberedName(name).base.toLocaleLowerCase('ru');
    const sameName = resources.find(
      (resource) =>
        splitNumberedName(resource.name).base.toLocaleLowerCase('ru') === base,
    );
    const source = sameName ?? resources[0];
    if (source) return source.staffServices.map((item) => item.serviceId);
    return this.catalog.findServiceIdsByFilter(locationId, {
      status: ServiceStatus.ACTIVE,
      performerKind: StaffKind.RESOURCE,
    });
  }

  /**
   * A new service of resources created without performers goes to every active resource of the location, in the
   * transaction that creates it. Resources that had no service take plan seats.
   */
  async assignAllResources(
    locationId: string,
    serviceId: string,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const resources = await tx.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.RESOURCES),
      },
      select: { id: true, _count: { select: { staffServices: true } } },
    });
    if (!resources.length) return 0;
    const { brandId } = await tx.location.findUniqueOrThrow({
      where: { id: locationId },
      select: { brandId: true },
    });
    await this.assertSeatsAvailable(
      brandId,
      tx,
      resources.filter((resource) => resource._count.staffServices === 0)
        .length,
    );
    const result = await tx.staffService.createMany({
      data: resources.map((resource) => ({
        staffId: resource.id,
        serviceId,
        kind: StaffKind.RESOURCE,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  async update(
    locationId: string,
    staffId: string,
    dto: UpdateStaffDto,
    actor: AuditActor,
  ): Promise<StaffWithAvatar> {
    const old = await this.findWithServiceCountInLocation(locationId, staffId);
    assertKindFields(old.kind, dto);
    if (dto.status !== undefined && dto.status !== old.status) {
      await this.changeStatus(
        locationId,
        staffId,
        { status: dto.status },
        actor,
      );
    }
    const { saved: staff, servicesChanged } = await this.db.$transaction(
      async (tx) => {
        const priceLevelId = await this.resolvePriceLevelId(
          locationId,
          dto.priceLevelId,
          tx,
        );
        if (dto.serviceIds !== undefined)
          await this.syncServices(tx, old, dto.serviceIds);
        const saved = await tx.staff.update({
          where: { id: staffId },
          data: {
            name: dto.name,
            roleTitle: dto.roleTitle,
            description: this.normalizeDescription(dto.description),
            onlineBooking: dto.onlineBooking,
            phone: dto.phone,
            email: dto.email,
            avatarFileId: dto.avatarFileId,
            employmentType: dto.employmentType,
            taxId: dto.taxId,
            employeeNumber: dto.employeeNumber,
            payoutMethod: dto.payoutMethod,
            payoutNote: dto.payoutNote,
            priceLevelId,
          },
          include: { avatarFile: true },
        });
        const changes = diffFields(old, saved, STAFF_AUDIT_FIELDS).filter(
          (change) => change.field !== 'status',
        );
        if (dto.serviceIds !== undefined) {
          const before = JSON.stringify(
            old.staffServices.map((item) => item.serviceId).sort(),
          );
          const after = JSON.stringify([...new Set(dto.serviceIds)].sort());
          if (before !== after)
            changes.push({ field: 'services', from: before, to: after });
        }
        if (changes.length > 0)
          await this.publisher.publish(tx, StaffUpdated, {
            locationId,
            actor,
            subject: { type: AuditEntity.STAFF, id: staffId },
            data: { staffId },
            audit: {
              entityType: AuditEntity.STAFF,
              entityId: staffId,
              eventType: AuditEvent.STAFF_UPDATED,
              actionType: AuditActionType.MODIFY,
              payload: { changes },
            },
          });
        return {
          saved,
          servicesChanged: changes.some((c) => c.field === 'services'),
        };
      },
    );
    await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    if (servicesChanged || old.priceLevelId !== staff.priceLevelId)
      await this.cache.invalidate(CacheDependency.pricing(locationId));
    return staff;
  }

  /**
   * Saves the services and the price level of a member in one transaction, with one audit
   * event. `withinTransaction` runs after the services are saved, in the same transaction
   * (personal prices need the service rows) and returns its own audit lines.
   */
  async setServiceSetup(
    locationId: string,
    staffId: string,
    setup: StaffServiceSetup,
    actor: AuditActor,
    withinTransaction?: (
      tx: Prisma.TransactionClient,
    ) => Promise<AuditFieldChange[]>,
  ): Promise<void> {
    const old = await this.findWithServiceCountInLocation(locationId, staffId);
    const wanted = [...new Set(setup.serviceIds)];
    const { priceChanged, servicesChanged } = await withTransactionRetry(
      'staff.service-setup',
      () =>
        this.db.$transaction(async (tx) => {
          const priceLevelId = await this.resolvePriceLevelId(
            locationId,
            setup.priceLevelId,
            tx,
          );
          await this.syncServices(tx, old, wanted);
          const saved =
            priceLevelId === undefined
              ? old
              : await tx.staff.update({
                  where: { id: staffId },
                  data: { priceLevelId },
                  include: { avatarFile: true },
                });
          const changes = diffFields(old, saved, STAFF_AUDIT_FIELDS);
          const before = JSON.stringify(
            old.staffServices.map((item) => item.serviceId).sort(),
          );
          const after = JSON.stringify([...wanted].sort());
          if (before !== after)
            changes.push({ field: 'services', from: before, to: after });
          const prices = (await withinTransaction?.(tx)) ?? [];
          if (changes.length > 0 || prices.length > 0)
            await this.publisher.publish(tx, StaffUpdated, {
              locationId,
              actor,
              subject: { type: AuditEntity.STAFF, id: staffId },
              data: { staffId },
              audit: {
                entityType: AuditEntity.STAFF,
                entityId: staffId,
                eventType: AuditEvent.STAFF_UPDATED,
                actionType: AuditActionType.MODIFY,
                payload: prices.length > 0 ? { changes, prices } : { changes },
              },
            });
          return {
            servicesChanged: before !== after,
            priceChanged:
              prices.length > 0 || old.priceLevelId !== saved.priceLevelId,
          };
        }),
    );
    await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    if (servicesChanged || priceChanged)
      await this.cache.invalidate(CacheDependency.pricing(locationId));
  }

  /**
   * The list warnings of active members by the location week: no shift this week, schedule
   * ends within 7 days. One query for the page. Inactive members and resources get none.
   */
  async listScheduleFlags(
    locationId: string,
    members: ReadonlyArray<{ id: string; status: StaffStatus; kind: StaffKind }>,
    now = new Date(),
  ): Promise<Map<string, StaffListFlags>> {
    // A resource has no schedule to warn about: only active people get flags.
    const active = members.filter(
      (member) =>
        member.status === StaffStatus.ACTIVE &&
        scopeOfKind(member.kind) === StaffScope.PEOPLE,
    );
    const flags = new Map<string, StaffListFlags>(
      members.map((member) => [
        member.id,
        { noShiftsThisWeek: false, scheduleEndsOn: null },
      ]),
    );
    if (active.length === 0) return flags;
    const { timezone } =
      await this.locationService.getBookingSettings(locationId);
    const today = TimeUtils.zonedDateStr(now, timezone);
    const weekStart = weekStartDay(today);
    const shifts = await this.db.staffShift.findMany({
      where: {
        staffId: { in: active.map((member) => member.id) },
        date: {
          gte: TimeUtils.dateOnly(weekStart),
          // The week plus the 7 days of the schedule warning: the last shift is looked for here.
          lte: TimeUtils.dateOnly(TimeUtils.addDaysStr(weekStart, 14)),
        },
      },
      select: { staffId: true, date: true },
    });
    const daysByStaff = new Map<string, string[]>();
    for (const shift of shifts)
      daysByStaff.set(shift.staffId, [
        ...(daysByStaff.get(shift.staffId) ?? []),
        TimeUtils.dateOnlyStr(shift.date),
      ]);
    for (const member of active) {
      const days = daysByStaff.get(member.id) ?? [];
      flags.set(member.id, {
        noShiftsThisWeek: hasNoShiftsThisWeek(days, today),
        scheduleEndsOn: scheduleEndsOn(days, today),
      });
    }
    return flags;
  }

  /**
   * Level id to store: undefined keeps the current one, null and the default level store null.
   * Reads PriceLevel directly: pricing imports staff, so a facade call would create a cycle.
   */
  private async resolvePriceLevelId(
    locationId: string,
    priceLevelId: string | null | undefined,
    tx: Prisma.TransactionClient,
  ): Promise<string | null | undefined> {
    if (priceLevelId == null) return priceLevelId;
    const level = await tx.priceLevel.findFirst({
      where: { id: priceLevelId, locationId },
      select: { id: true, isDefault: true },
    });
    if (!level)
      throw new AppException(
        ErrorCode.PRICE_LEVEL_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return level.isDefault ? null : level.id;
  }

  /**
   * Applies the new service set as a diff so untouched rows keep their personal price. The first service of an active
   * card takes a plan seat; a service of the other kind is 409 (composite key).
   */
  private async syncServices(
    tx: Prisma.TransactionClient,
    staff: Pick<Staff, 'id' | 'kind' | 'status' | 'locationId'>,
    serviceIds: string[],
  ): Promise<void> {
    const wanted = [...new Set(serviceIds)];
    const staffId = staff.id;
    const had = await tx.staffService.count({ where: { staffId } });
    if (had === 0 && wanted.length && staff.status === StaffStatus.ACTIVE) {
      const location = await this.locationService.findById(staff.locationId);
      await this.assertSeatsAvailable(location.brandId, tx);
    }
    await tx.staffService.deleteMany({
      where: { staffId, serviceId: { notIn: wanted } },
    });
    if (wanted.length)
      await mapPerformerKindMismatch(() =>
        tx.staffService.createMany({
          data: wanted.map((serviceId) => ({
            staffId,
            serviceId,
            kind: staff.kind,
          })),
          skipDuplicates: true,
        }),
      );
  }

  /** Staff who perform the service, by name, with their personal price for it. */
  async listServicePriceRows(
    locationId: string,
    serviceId: string,
  ): Promise<StaffServicePriceRow[]> {
    const rows = await this.db.staffService.findMany({
      where: {
        serviceId,
        staff: { location: ACTIVE_LOCATION_WHERE, locationId },
      },
      select: { price: true, staff: { include: { avatarFile: true } } },
      orderBy: [{ staff: { name: 'asc' } }, { staffId: 'asc' }],
    });
    return rows.map(({ price, staff }) => ({ staff, personalPrice: price }));
  }

  /** Personal prices of the active staff of the location, by staff name and service. */
  async listPersonalPriceRows(
    locationId: string,
  ): Promise<StaffPersonalPriceRow[]> {
    const rows = await this.db.staffService.findMany({
      where: {
        price: { not: null },
        staff: {
          location: ACTIVE_LOCATION_WHERE,
          locationId,
          status: StaffStatus.ACTIVE,
        },
      },
      select: {
        serviceId: true,
        price: true,
        staff: { include: { avatarFile: true } },
      },
      orderBy: [{ staff: { name: 'asc' } }, { staffId: 'asc' }],
    });
    return rows.flatMap(({ staff, serviceId, price }) =>
      price === null ? [] : [{ staff, serviceId, price }],
    );
  }

  /** Every service assignment of the active staff of the location, by staff name, with the personal price. */
  async listActiveAssignments(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<StaffAssignmentRow[]> {
    const rows = await db.staffService.findMany({
      where: {
        staff: {
          location: ACTIVE_LOCATION_WHERE,
          locationId,
          status: StaffStatus.ACTIVE,
        },
      },
      select: {
        staffId: true,
        serviceId: true,
        price: true,
        staff: { select: { name: true } },
      },
      orderBy: [
        { staff: { name: 'asc' } },
        { staffId: 'asc' },
        { serviceId: 'asc' },
      ],
    });
    return rows.map(({ staffId, serviceId, price, staff }) => ({
      staffId,
      staffName: staff.name,
      serviceId,
      price,
    }));
  }

  /** Personal prices of one staff member for every service they perform. */
  async readServicePrices(
    locationId: string,
    staffId: string,
  ): Promise<StaffServicePrices> {
    const staff = await this.db.staff.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: staffId, locationId },
      select: {
        id: true,
        priceLevelId: true,
        staffServices: {
          select: { serviceId: true, price: true },
          orderBy: { serviceId: 'asc' },
        },
      },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    return {
      staffId: staff.id,
      priceLevelId: staff.priceLevelId,
      items: staff.staffServices.map(({ serviceId, price }) => ({
        serviceId,
        personalPrice: price,
      })),
    };
  }

  /**
   * Sets (or, with null, resets) the personal prices of one staff member by service id.
   * Every service must be assigned to the staff member. Returns the previous prices.
   */
  async setServicePrices(
    locationId: string,
    staffId: string,
    prices: ReadonlyMap<string, string | null>,
    tx: Prisma.TransactionClient,
  ): Promise<Map<string, Prisma.Decimal | null>> {
    const staff = await tx.staff.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: staffId, locationId },
      select: { id: true, kind: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    if (
      staff.kind === StaffKind.RESOURCE &&
      [...prices.values()].some((price) => price !== null)
    )
      throw new AppException(
        ErrorCode.STAFF_RESOURCE_FIELDS,
        HttpStatus.BAD_REQUEST,
      );
    const rows = await tx.staffService.findMany({
      where: { staffId, serviceId: { in: [...prices.keys()] } },
      select: { serviceId: true, price: true },
    });
    if (rows.length !== prices.size)
      throw new AppException(
        ErrorCode.STAFF_SERVICE_NOT_ASSIGNED,
        HttpStatus.BAD_REQUEST,
      );
    for (const [serviceId, price] of prices)
      await tx.staffService.update({
        where: { staffId_serviceId: { staffId, serviceId } },
        data: { price },
      });
    return new Map(rows.map((row) => [row.serviceId, row.price]));
  }

  /**
   * Sets (or, with null, resets) the personal prices of one service by staff id. Every staff
   * member must perform the service. Returns the previous prices.
   */
  async setPricesForService(
    locationId: string,
    serviceId: string,
    prices: ReadonlyMap<string, string | null>,
    tx: Prisma.TransactionClient,
  ): Promise<Map<string, Prisma.Decimal | null>> {
    const rows = await tx.staffService.findMany({
      where: {
        serviceId,
        staffId: { in: [...prices.keys()] },
        staff: { location: ACTIVE_LOCATION_WHERE, locationId },
      },
      select: { staffId: true, price: true, kind: true },
    });
    if (rows.length !== prices.size)
      throw new AppException(
        ErrorCode.STAFF_SERVICE_NOT_ASSIGNED,
        HttpStatus.BAD_REQUEST,
      );
    if (
      rows.some(
        (row) =>
          row.kind === StaffKind.RESOURCE && prices.get(row.staffId) !== null,
      )
    )
      throw new AppException(
        ErrorCode.STAFF_RESOURCE_FIELDS,
        HttpStatus.BAD_REQUEST,
      );
    for (const [staffId, price] of prices)
      await tx.staffService.update({
        where: { staffId_serviceId: { staffId, serviceId } },
        data: { price },
      });
    return new Map(rows.map((row) => [row.staffId, row.price]));
  }

  /** Staff per price level; the key null is the staff on the default level. */
  async countByPriceLevel(
    locationId: string,
    scope: StaffScope,
  ): Promise<Map<string | null, number>> {
    const rows = await this.db.staff.groupBy({
      by: ['priceLevelId'],
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        ...staffScopeWhere(scope),
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.priceLevelId, row._count._all]));
  }

  /** Moves the staff of a level to the default level (null), as a level becomes the default one. */
  async resetPriceLevel(
    levelId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.staff.updateMany({
      where: { priceLevelId: levelId },
      data: { priceLevelId: null },
    });
  }

  /** Accounts linked to these staff members of the location; staff without an account are skipped. */
  async findLinkedUserIds(
    locationId: string,
    staffIds: string[],
  ): Promise<string[]> {
    if (!staffIds.length) return [];
    const rows = await this.db.staff.findMany({
      where: { locationId, id: { in: staffIds }, userId: { not: null } },
      select: { userId: true },
    });
    return [...new Set(rows.flatMap((row) => row.userId ?? []))];
  }

  async findById(staffId: string): Promise<StaffWithAvatar> {
    const staff = await this.db.staff.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, id: staffId },
      include: { avatarFile: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    return staff;
  }

  async findWithServiceCount(staffId: string): Promise<StaffWithServiceCount> {
    const staff = await this.db.staff.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, id: staffId },
      include: staffViewInclude,
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    return staff;
  }

  async findWithServiceCountInLocation(
    locationId: string,
    staffId: string,
  ): Promise<StaffWithServiceCount> {
    const staff = await this.db.staff.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: staffId, locationId },
      include: staffViewInclude,
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    return staff;
  }

  private normalizeDescription(
    value: string | null | undefined,
  ): string | null | undefined {
    if (value == null) return value;
    const html = sanitizeRichHtml(value);
    if (!html) return null;
    if (html.length > STAFF_DESCRIPTION_MAX_LENGTH) {
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
    }
    return html;
  }

  private async findInLocation(
    locationId: string,
    staffId: string,
  ): Promise<StaffWithAvatar> {
    const staff = await this.db.staff.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: staffId, locationId },
      include: { avatarFile: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    return staff;
  }

  private buildWhere(
    locationId: string,
    filter: StaffFilterDto,
  ): Prisma.StaffWhereInput {
    const where: Prisma.StaffWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
      kind: filter.kind,
    };
    const search = filter.search?.trim();
    if (search) {
      const terms = search.split(regularExpressions.whitespace).filter(Boolean);
      where.AND = terms.map((term) => ({
        name: { contains: term, mode: 'insensitive' as const },
      }));
    }
    if (filter.status !== undefined) where.status = filter.status;
    return where;
  }

  async search(
    locationId: string,
    dto: StaffSearchRequestDto,
  ): Promise<PaginatedResult<StaffWithServiceCount>> {
    const where = this.buildWhere(locationId, dto);
    const findArgs: Prisma.StaffFindManyArgs = {
      where,
      orderBy: this.searchOrder(dto),
      include: staffViewInclude,
    };
    // Pickers load every row at once.
    if (!dto.isExport) {
      findArgs.skip = (dto.page - 1) * dto.pageSize;
      findArgs.take = dto.pageSize;
    }

    const [items, totalItems] = await this.db.$transaction([
      this.db.staff.findMany({ ...findArgs, include: staffViewInclude }),
      this.db.staff.count({ where }),
    ]);

    return { items, totalItems };
  }

  /** Up to `take` staff members after `after` in the list order and filters, for the export. */
  async exportPage(
    locationId: string,
    filter: StaffFilterDto,
    after: StaffWithServiceCount | null,
    take: number,
  ): Promise<StaffWithServiceCount[]> {
    const where = this.buildWhere(locationId, filter);
    const orderBy = this.searchOrder(filter);
    const statuses = await enumOrder(this.db, 'StaffStatus');
    return this.db.staff.findMany({
      where: after
        ? {
            AND: [
              where,
              keysetWhere<Prisma.StaffWhereInput>(orderBy, after, {
                status: statuses,
              }),
            ],
          }
        : where,
      orderBy,
      include: staffViewInclude,
      take,
    });
  }

  /** Nullable fields name where NULL goes (the Postgres default), so the export can walk them. */
  private searchOrder(
    filter: Pick<StaffFilterDto, 'orderBy' | 'orderDirection'>,
  ): Prisma.StaffOrderByWithRelationInput[] {
    const direction = filter.orderDirection ?? OrderDirection.DESC;
    const field = filter.orderBy ?? StaffSearchOrderBy.CREATED_AT;
    const nullable =
      field === StaffSearchOrderBy.PHONE ||
      field === StaffSearchOrderBy.ROLE_TITLE;
    return stableOrderBy<Prisma.StaffOrderByWithRelationInput>(
      nullable
        ? {
            [field]: {
              sort: direction,
              nulls: direction === OrderDirection.ASC ? 'last' : 'first',
            },
          }
        : { [field]: direction },
      direction,
    );
  }

  resolveStaffForService(
    locationId: string,
    serviceId: string,
    staffId?: string,
    tx?: Prisma.TransactionClient,
    onlineOnly = false,
  ): Promise<{ id: string }[]> {
    return (tx ?? this.db).staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        ...(staffId ? { id: staffId } : {}),
        ...(onlineOnly ? { onlineBooking: true } : {}),
        status: StaffStatus.ACTIVE,
        staffServices: { some: { serviceId } },
      },
      select: { id: true },
    });
  }

  async resolveStaffingForServices(
    locationId: string,
    serviceIds: string[],
  ): Promise<{
    coverableBySingle: { id: string; name: string }[];
    requiresMultiple: boolean;
  }> {
    const uniqueServiceIds = [...new Set(serviceIds)];
    if (uniqueServiceIds.length === 0)
      return { coverableBySingle: [], requiresMultiple: false };

    const staff = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
        staffServices: { some: { serviceId: { in: uniqueServiceIds } } },
      },
      select: {
        id: true,
        name: true,
        staffServices: { select: { serviceId: true } },
      },
      orderBy: { name: 'asc' },
    });

    const coverableBySingle = staff
      .filter((member) => {
        const performed = new Set(
          member.staffServices.map((service) => service.serviceId),
        );
        return uniqueServiceIds.every((serviceId) => performed.has(serviceId));
      })
      .map((member) => ({ id: member.id, name: member.name }));

    return {
      coverableBySingle,
      requiresMultiple: coverableBySingle.length === 0,
    };
  }

  async servicesPerformableBy(
    locationId: string,
    staffId: string,
  ): Promise<string[]> {
    const staff = await this.db.staff.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        id: staffId,
        locationId,
        status: StaffStatus.ACTIVE,
      },
      select: { staffServices: { select: { serviceId: true } } },
    });
    return staff?.staffServices.map((service) => service.serviceId) ?? [];
  }

  async changeStatus(
    locationId: string,
    staffId: string,
    dto: ChangeStaffStatusDto,
    actor: AuditActor,
  ): Promise<void> {
    const staff = await this.findInLocation(locationId, staffId);
    if (staff.status === dto.status)
      throw new AppException(
        ErrorCode.STAFF_STATUS_ALREADY_SET,
        HttpStatus.CONFLICT,
      );

    const now = new Date();
    const location = await this.locationService.findById(locationId);
    const revokedUserId = await this.db.$transaction(async (tx) => {
      await this.access.lockBrand(location.brandId, tx);
      const current = await tx.staff.findUniqueOrThrow({
        where: { id: staffId },
      });
      if (dto.status === StaffStatus.INACTIVE)
        await this.protectPlatformAccount(current.userId, actor.id, tx);
      if (
        dto.status === StaffStatus.ACTIVE &&
        (await tx.staffService.count({ where: { staffId } })) > 0
      )
        await this.assertSeatsAvailable(location.brandId, tx);
      if (dto.status === StaffStatus.INACTIVE) {
        await this.access.revokeStaffAccess(
          location.brandId,
          locationId,
          staffId,
          current.userId,
          tx,
          actor.id ?? 'system',
        );
        if (current.userId)
          await this.releaseAccessProfile(locationId, current.userId, tx);
      }
      await tx.staff.update({
        where: { id: staffId },
        data: { status: dto.status },
      });
      if (dto.status === StaffStatus.INACTIVE) {
        await tx.staffShift.deleteMany({
          where: {
            staffId,
            date: {
              gte: TimeUtils.dateOnly(
                shiftsRemovedFromDay(now, location.timezone),
              ),
            },
          },
        });
      }
      await this.publisher.publish(tx, StaffStatusChanged, {
        locationId,
        actor,
        subject: { type: AuditEntity.STAFF, id: staffId },
        data: { staffId, status: dto.status },
        audit: {
          entityType: AuditEntity.STAFF,
          entityId: staffId,
          eventType: AuditEvent.STAFF_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            changes: [{ field: 'status', from: staff.status, to: dto.status }],
          },
        },
        occurredAt: now,
      });
      return dto.status === StaffStatus.INACTIVE ? current.userId : null;
    });
    if (revokedUserId) await this.access.invalidateUsers([revokedUserId]);

    await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    await this.cache.invalidate(CacheDependency.staffSchedule(locationId));
  }

  async delete(
    locationId: string,
    staffId: string,
    actor: AuditActor,
  ): Promise<void> {
    const staff = await this.findInLocation(locationId, staffId);
    const location = await this.locationService.findById(locationId);
    try {
      const removedUserId = await this.db.$transaction(async (tx) => {
        await this.access.lockBrand(location.brandId, tx);
        const current = await tx.staff.findUniqueOrThrow({
          where: { id: staffId },
        });
        await this.protectPlatformAccount(current.userId, actor?.id, tx);
        await this.access.revokeStaffAccess(
          location.brandId,
          locationId,
          staffId,
          current.userId,
          tx,
          actor?.id ?? 'system',
        );
        await tx.staff.delete({ where: { id: staffId } });
        await this.publisher.publish(tx, StaffDeleted, {
          brandId: location.brandId,
          locationId,
          actor,
          subject: { type: AuditEntity.STAFF, id: staffId },
          data: { staffId },
          audit: {
            entityType: AuditEntity.STAFF,
            entityId: staffId,
            eventType: AuditEvent.STAFF_DELETED,
            actionType: AuditActionType.DELETE,
            payload: { name: staff.name },
          },
        });
        return current.userId;
      });
      if (removedUserId) await this.access.invalidateUsers([removedUserId]);
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.FOREIGN_KEY_VIOLATION) {
        const constraint = String(e?.meta?.constraint ?? '');
        throw new AppException(
          constraint.includes('StaffEarning')
            ? ErrorCode.STAFF_HAS_EARNINGS
            : ErrorCode.STAFF_HAS_BOOKINGS,
          HttpStatus.CONFLICT,
        );
      }
      throw e;
    }
    await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    await this.cache.invalidate(CacheDependency.staffSchedule(locationId));
  }

  private async protectPlatformAccount(
    userId: string | null,
    actorId: string | null | undefined,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (
      userId &&
      userId !== actorId &&
      (await this.users.findById(userId, tx)).role === 'ADMIN'
    )
      throw new ForbiddenException(
        'Platform administrator access cannot be changed',
      );
  }

  async getStatusCounts(
    locationId: string,
    scope: StaffScope,
  ): Promise<StaffStatusCountResponseDto[]> {
    const rows = await this.db.staff.groupBy({
      by: ['status'],
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        ...staffScopeWhere(scope),
      },
      _count: { _all: true },
    });
    return rows.map((r) => {
      const dto = new StaffStatusCountResponseDto();
      dto.status = r.status;
      dto.count = r._count._all;
      return dto;
    });
  }

  async getShifts(
    locationId: string,
    staffId: string,
    dto: GetShiftsRequestDto,
  ): Promise<StaffShift[]> {
    await this.findInLocation(locationId, staffId);
    return this.db.staffShift.findMany({
      where: {
        staff: { location: ACTIVE_LOCATION_WHERE },
        staffId,
        date: { gte: new Date(dto.from), lte: new Date(dto.to) },
      },
      orderBy: { date: 'asc' },
    });
  }

  async replaceShifts(
    locationId: string,
    staffId: string,
    dto: ReplaceShiftsRequestDto,
    actor: AuditActor,
  ): Promise<StaffShift[]> {
    const staff = await this.findInLocation(locationId, staffId);
    const after = await this.db.$transaction((tx) =>
      this.writeShifts(tx, staff, dto, actor),
    );
    await this.cache.invalidate(CacheDependency.staffSchedule(locationId));
    return after;
  }

  /** The same shifts for several staff members in one transaction: all of them or none. */
  async replaceStaffShifts(
    locationId: string,
    dto: ReplaceStaffShiftsRequestDto,
    actor: AuditActor,
  ): Promise<void> {
    const staff = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        id: { in: dto.staffIds },
      },
    });
    if (staff.length !== dto.staffIds.length)
      throw new NotFoundException('Staff member not found');
    if (staff.some((member) => member.kind === StaffKind.RESOURCE))
      throw new AppException(
        ErrorCode.STAFF_SHIFTS_RESOURCE,
        HttpStatus.BAD_REQUEST,
      );
    await this.db.$transaction(async (tx) => {
      for (const member of staff)
        await this.writeShifts(tx, member, dto, actor);
    });
    await this.cache.invalidate(CacheDependency.staffSchedule(locationId));
  }

  private async writeShifts(
    tx: Prisma.TransactionClient,
    staff: Staff,
    dto: ReplaceShiftsRequestDto,
    actor: AuditActor,
  ): Promise<StaffShift[]> {
    const staffId = staff.id;
    const from = new Date(dto.from);
    const to = new Date(dto.to);
    const before = await tx.staffShift.findMany({
      where: { staffId, date: { gte: from, lte: to } },
      orderBy: { date: 'asc' },
    });
    await tx.staffShift.deleteMany({
      where: { staffId, date: { gte: from, lte: to } },
    });

    if (dto.shifts.length === 0) {
      await this.publishShifts(tx, staff, dto, actor, before, []);
      return [];
    }

    await tx.staffShift.createMany({
      data: dto.shifts.map((s) => ({
        staffId,
        date: new Date(s.date),
        startTime: parseTime(s.startTime),
        endTime: parseTime(s.endTime),
      })),
    });

    const after = await tx.staffShift.findMany({
      where: {
        staff: { location: ACTIVE_LOCATION_WHERE },
        staffId,
        date: { gte: from, lte: to },
      },
      orderBy: { date: 'asc' },
    });
    await this.publishShifts(tx, staff, dto, actor, before, after);
    return after;
  }

  private async publishShifts(
    tx: Prisma.TransactionClient,
    staff: Staff,
    dto: ReplaceShiftsRequestDto,
    actor: AuditActor,
    before: StaffShift[],
    after: StaffShift[],
  ): Promise<void> {
    const toItem = (shift: StaffShift) => ({
      date: TimeUtils.dateOnlyStr(shift.date),
      startTime: shift.startTime.toISOString().slice(11, 16),
      endTime: shift.endTime.toISOString().slice(11, 16),
    });
    await this.publisher.publish(tx, StaffShiftsUpdated, {
      locationId: staff.locationId,
      actor,
      subject: { type: AuditEntity.STAFF, id: staff.id },
      data: { staffId: staff.id, from: dto.from, to: dto.to },
      audit: {
        entityType: AuditEntity.STAFF,
        entityId: staff.id,
        eventType: AuditEvent.STAFF_SHIFTS_UPDATED,
        actionType: AuditActionType.MODIFY,
        payload: {
          startDate: dto.from,
          endDate: dto.to,
          before: before.map(toItem),
          after: after.map(toItem),
        },
      },
    });
  }
}

function parseTime(hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(0);
  d.setUTCHours(h, m, 0, 0);
  return d;
}
