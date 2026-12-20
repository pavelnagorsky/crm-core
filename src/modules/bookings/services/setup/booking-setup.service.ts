import { HttpStatus, Injectable } from '@nestjs/common';
import { LocationFeature, Prisma, ServiceKind } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { assignStaff } from '../../../calendar/rules/assign-staff.js';
import { lineStaffRequest } from '../../../calendar/rules/line-staff-request.js';
import { hasSharedStage } from '../../../calendar/rules/stage-layout.js';
import { PUBLIC_PARTY_MAX } from '../../../calendar/constants/party.constants.js';
import {
  personGroup,
  planLines,
} from '../../../calendar/rules/booking-lines.js';
import { LinePlanRequest } from '../../../calendar/interfaces/line-plan-request.interface.js';
import { PartyLine } from '../../../calendar/interfaces/party-line.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingFacade } from '../../../billing/billing.facade.js';
import { ProductsService } from '../../../products/services/products.service.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { BundleMetrics } from '../../../services/utils/bundle-metrics.js';
import { PricingFacade } from '../../../pricing/pricing.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { BookingResolveRequestDto } from '../../dto/booking-resolve-request.dto.js';
import { BookingSelectionResolution } from '../../interfaces/booking-selection-resolution.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BookingSelectionService } from '../booking-selection.service.js';
import { BookingSchedulingService } from '../booking-scheduling.service.js';
import { BookingExecutionMode } from '../../enums/booking-execution-mode.enum.js';
import { StaffSelectionMode } from '../../enums/staff-selection-mode.enum.js';
import { BookingSetup } from '../../interfaces/booking-setup.interface.js';
import { BookingSelectionQuote } from '../../interfaces/booking-selection-quote.interface.js';
import { BookingServiceStaff } from '../../interfaces/booking-service-staff.interface.js';
import { ClientBookingWindow } from '../../interfaces/client-booking-window.interface.js';
import { assertSingleSelectionKind } from '../../rules/booking-selection.rules.js';
import { chosenDurations } from '../../../services/rules/booking-line.rules.js';
import { BookingServiceCatalog } from '../../../services/catalog/interfaces/booking-service-catalog.interface.js';
import { BookingStaff } from '../../../staff/interfaces/booking-staff.interface.js';
import {
  buildBookingSetupPrices,
  buildCatalogListPrices,
} from '../../rules/booking-setup-prices.rules.js';
import {
  onlineBookingDates,
  visitTimeAt,
} from '../../rules/booking-visit-time.rules.js';
import { BookingPriceWindow } from '../../interfaces/booking-price-window.interface.js';
import { BookingStaffOption } from '../../interfaces/booking-staff-option.interface.js';
import { PriceRange } from '../../../pricing/engine/interfaces/price-range.interface.js';
import { PriceAdjustmentKind } from '../../../pricing/engine/enums/price-adjustment-kind.enum.js';
import { PromotionChannel } from '../../../pricing/engine/enums/promotion-channel.enum.js';
import { QuoteContext } from '../../../pricing/engine/interfaces/quote-context.interface.js';
import { PriceBook } from '../../../pricing/engine/price-book.js';
import { RangeUnitsCalculator } from '../../../pricing/engine/calculators/range-units.calculator.js';
import { ResolvedBookingItem } from '../../interfaces/resolved-booking-item.interface.js';
import { PricingMode } from '../../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../../pricing/enums/quote-subject-kind.enum.js';
import { PricingSession } from '../../../pricing/session/pricing-session.js';
import { PromotionPublicService } from '../../../pricing/services/promotion-public.service.js';
import { bookingSetupPromotionLabels } from '../../rules/booking-setup-promotions.rules.js';
import {
  staffLinePrice,
  staffVisitPrice,
} from '../../rules/booking-staff-price.rules.js';
import { LineDurationChannel } from '../../../services/enums/line-duration-channel.enum.js';

@Injectable()
export class BookingSetupService {
  constructor(
    private readonly serviceCatalog: ServiceCatalogFacade,
    private readonly staffService: StaffService,
    private readonly productsService: ProductsService,
    private readonly locationService: LocationService,
    private readonly selection: BookingSelectionService,
    private readonly scheduling: BookingSchedulingService,
    private readonly billing: BillingFacade,
    private readonly pricing: PricingFacade,
    private readonly promotions: PromotionPublicService,
  ) {}

  /**
   * `listPrices` (the cabinet setup) adds the price-list ranges by staff to every catalog
   * item: listPriceFrom / listPriceTo, no surcharges, no promotions.
   */
  async getBookingSetup(
    locationId: string,
    { listPrices = false }: { listPrices?: boolean } = {},
  ): Promise<BookingSetup> {
    const settings = this.locationService.getBookingSettings(locationId);
    // An unknown online client without a code.
    const pricing = this.pricing.open(locationId, PricingMode.PREVIEW, {
      kind: QuoteSubjectKind.VISIT,
      channel: PromotionChannel.ONLINE,
      visitStartAt: null,
    });
    const [catalog, staff, products, location, isOnlineBookingAvailable, book] =
      await Promise.all([
        this.serviceCatalog.loadForBooking(locationId),
        // The cabinet (`listPrices`) books any master; the public booking only the ones shown online.
        listPrices
          ? this.staffService.listActiveWithServices(locationId)
          : this.staffService.listOnlineWithServices(locationId),
        this.productsService.listForPublicCatalog(locationId),
        settings,
        settings.then(({ brandId }) =>
          this.billing.isOnlineBookingOpen(brandId),
        ),
        pricing.book(),
      ]);
    const groupsEnabled = location.features.includes(LocationFeature.GROUPS);
    const shown = listPrices ? catalog : onlineCatalog(catalog, groupsEnabled);
    const isGroup = ({ kind }: { kind: ServiceKind }) =>
      kind === ServiceKind.GROUP;
    // "From" prices include the promotions every online client gets without a code.
    const context = await this.onlineContext(pricing, book, null, true);
    const dates = onlineBookingDates(location);
    const { promotions, hasPromoCodes } =
      book.promotionRules().length > 0
        ? await this.promotions.listForBookingSetup(
            locationId,
            dates[0],
            dates[dates.length - 1],
          )
        : { promotions: [], hasPromoCodes: false };
    const prices = buildBookingSetupPrices(
      book,
      catalog,
      staff,
      dates,
      context,
    );
    const labels = bookingSetupPromotionLabels(promotions, catalog, prices);
    const list = listPrices
      ? buildCatalogListPrices(book, catalog, staff)
      : null;
    const withList = (range: PriceRange | undefined) =>
      range
        ? {
            listPriceFrom: MoneyUtils.fromMinor(range.min),
            listPriceTo: MoneyUtils.fromMinor(range.max),
          }
        : {};
    return {
      catalog: shown,
      hasGroupSessions: groupsEnabled && shown.services.some(isGroup),
      onlyGroupServices:
        shown.services.length > 0 && shown.services.every(isGroup),
      staff,
      products,
      isOnlineBookingAvailable,
      anyStaffEnabled: location.anyStaffEnabled,
      prices: {
        ...prices,
        services: new Map(
          [...prices.services].map(([id, range]) => [
            id,
            {
              ...range,
              ...withList(list?.services.get(id)),
              promotion: labels.services.get(id) ?? null,
            },
          ]),
        ),
        bundles: new Map(
          [...prices.bundles].map(([id, range]) => [
            id,
            {
              ...range,
              ...withList(list?.bundles.get(id)),
              promotion: labels.bundles.get(id) ?? null,
            },
          ]),
        ),
      },
      promotions,
      hasPromoCodes,
    };
  }

  async resolveBookingSelection(
    locationId: string,
    dto: BookingResolveRequestDto,
  ): Promise<BookingSelectionResolution> {
    assertSingleSelectionKind(dto);
    const prices = this.pricing.open(locationId, PricingMode.PREVIEW);
    const [{ services, bundles }, book, location] = await Promise.all([
      this.serviceCatalog.loadForBooking(locationId),
      prices.book(),
      this.locationService.getBookingSettings(locationId),
    ]);
    const { bundle, selected, executionMode } = this.pickSelection(
      dto,
      services,
      bundles,
    );
    const lines = this.selectionLines(
      dto,
      bundle,
      selected ?? [],
      executionMode,
    );
    // The cabinet dialog resolves here too and names the first place of a resource; the
    // online refusal of a named place lives in the slots, the price and the booking.
    const requested = lineStaffRequest(
      lines,
      dto.staffId,
      dto.staffAssignments,
      [],
      false,
    );
    // Public only: the cabinet does not resolve selections here.
    const directory =
      await this.staffService.listOnlineWithServices(locationId);
    const availableServiceIds = this.availableServiceIds(
      dto.staffId,
      services,
      bundles,
      directory,
    );
    if (!selected?.length)
      return this.emptySelection(dto.staffId, directory, availableServiceIds);

    const selectedIds = selected.map((service) => service.id);
    const priceBundleId = bundle?.id ?? null;
    this.pricing.assertPriceable(book, priceBundleId, selectedIds);
    // Lengths the guest picked for hourly services; the rest keep their default.
    const chosen = chosenDurations(
      new Map(selected.map((service) => [service.id, service])),
      dto.durations?.map((entry) => ({
        key: entry.serviceId,
        minutes: entry.minutes,
      })),
      LineDurationChannel.ONLINE,
    );
    const { pricing, quote } = await this.selectionQuote(
      prices,
      book,
      location,
      dto,
      priceBundleId,
      lines,
      lines.map((line) => chosen.get(line.serviceId) ?? null),
    );
    const staff = this.selectionStaff(directory, selected, quote, requested);
    const preview = dto.startAt
      ? await this.preview(locationId, dto, pricing, quote.context)
      : null;
    const resolvedItems = preview?.items ?? [];
    const metricsSelection = {
      executionMode,
      items: selected.map((service) => ({
        service: {
          ...service,
          durationMinutes: chosen.get(service.id) ?? service.durationMinutes,
        },
      })),
    };

    return {
      availableServiceIds,
      availableStaff: staff.availableStaff,
      staffByService: staff.staffByService,
      canAssignStaff: staff.canAssignStaff,
      resolvedItems,
      staffSelection: staff.staffSelection,
      totalDuration: BundleMetrics.durationMinutes(metricsSelection),
      clientDuration: BundleMetrics.clientDurationMinutes(metricsSelection),
      totalListPrice: this.totalListPrice(
        quote,
        lines.map(
          (line) =>
            chosen.get(line.serviceId) ??
            selected[line.service].durationMinutes,
        ),
      ),
      totalPrice: dto.startAt
        ? resolvedItems.reduce(
            (sum, item) => sum.plus(item.chargedPrice),
            MoneyUtils.decimal(0),
          )
        : null,
      promoCode: preview?.promoCode ?? null,
    };
  }

  /** Lines of the public selection (docs/booking-party-api.md). */
  private selectionLines(
    dto: BookingResolveRequestDto,
    bundle: { people: number | null } | undefined,
    selected: LinePlanRequest['services'],
    executionMode: BookingExecutionMode,
  ): PartyLine[] {
    return planLines({
      services: selected,
      bundle: bundle
        ? {
            people: bundle.people,
            together: executionMode === BookingExecutionMode.PARALLEL,
          }
        : null,
      partySize: dto.partySize,
      cabinet: false,
    });
  }

  /** The bundle or the services the request names, from the bookable catalog. */
  private pickSelection(
    dto: BookingResolveRequestDto,
    services: BookingServiceCatalog['services'],
    bundles: BookingServiceCatalog['bundles'],
  ) {
    const serviceById = new Map(
      services.map((service) => [service.id, service]),
    );
    const bundle = dto.bundleId
      ? bundles.find((item) => item.id === dto.bundleId)
      : undefined;
    const selected = dto.bundleId
      ? bundle?.items.map((item) => item.service)
      : dto.serviceIds
          ?.map((id) => serviceById.get(id))
          .filter(
            (service): service is NonNullable<typeof service> => !!service,
          );
    const executionMode =
      (bundle?.executionMode as BookingExecutionMode | undefined) ??
      BookingExecutionMode.SEQUENTIAL;

    if (
      (dto.bundleId && !bundle) ||
      (dto.serviceIds?.length && selected?.length !== dto.serviceIds.length)
    ) {
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    return { bundle, selected, executionMode };
  }

  /**
   * Everything bookable; with a staff member, the services they perform and the bundles they
   * can take: all items of a sequential bundle, a complete team for a parallel one.
   */
  private availableServiceIds(
    staffId: string | undefined,
    services: BookingServiceCatalog['services'],
    bundles: BookingServiceCatalog['bundles'],
    directory: BookingStaff[],
  ): string[] {
    if (!staffId)
      return [
        ...services.map((service) => service.id),
        ...bundles.map((item) => item.id),
      ];
    const performable = new Set(
      directory
        .find((member) => member.id === staffId)
        ?.staffServices.map((item) => item.serviceId) ?? [],
    );
    const available = services
      .filter((service) => performable.has(service.id))
      .map((service) => service.id);
    for (const item of bundles) {
      const parallel =
        item.executionMode === BookingExecutionMode.PARALLEL &&
        item.items.length > 1;
      const team =
        parallel &&
        assignStaff(
          item.items.map((entry, index) => ({
            itemId: String(index),
            stage: 0,
            staffIds: directory
              .filter((member) =>
                member.staffServices.some(
                  (skill) => skill.serviceId === entry.serviceId,
                ),
              )
              .map((member) => member.id),
          })),
        );
      if (
        parallel
          ? team
          : item.items.every((entry) => performable.has(entry.serviceId))
      ) {
        available.push(item.id);
      }
    }
    return available;
  }

  /** Nothing selected yet: the staff to pick from, without prices. */
  private emptySelection(
    staffId: string | undefined,
    directory: BookingStaff[],
    availableServiceIds: string[],
  ): BookingSelectionResolution {
    const availableStaff = directory
      .filter((member) => !staffId || member.id === staffId)
      .map(({ id, name }) => ({
        id,
        name,
        price: MoneyUtils.decimal(0),
        priceTo: MoneyUtils.decimal(0),
      }));
    return {
      availableServiceIds,
      availableStaff,
      staffSelection: StaffSelectionMode.SINGLE,
      totalDuration: 0,
      clientDuration: 0,
      totalListPrice: new Prisma.Decimal(0),
      staffByService: [],
      canAssignStaff: availableStaff.length > 0,
      resolvedItems: [],
      totalPrice: null,
      promoCode: null,
    };
  }

  private async selectionQuote(
    prices: PricingSession,
    book: PriceBook,
    location: Pick<
      ClientBookingWindow,
      'timezone' | 'advanceBookingWindowDays'
    >,
    dto: BookingResolveRequestDto,
    bundleId: string | null,
    lines: PartyLine[],
    minutes: (number | null)[],
  ): Promise<{ pricing: PricingSession; quote: BookingSelectionQuote }> {
    // Exact prices at the requested start, else ranges over the online booking window.
    const window: BookingPriceWindow = dto.startAt
      ? {
          visit: visitTimeAt(
            TimeUtils.localToUtc(dto.startAt, location.timezone),
            location.timezone,
          ),
          dates: [],
        }
      : { visit: null, dates: onlineBookingDates(location) };
    // Online: the code and the client found by phone; the exact start counts lead time.
    const pricing = prices.forSubject({
      kind: QuoteSubjectKind.VISIT,
      channel: PromotionChannel.ONLINE,
      visitStartAt: dto.startAt
        ? TimeUtils.localToUtc(dto.startAt, location.timezone)
        : null,
      promoCode: dto.promoCode ?? null,
      phone: dto.clientPhone ?? null,
    });
    const context = await this.onlineContext(
      pricing,
      book,
      dto.clientPhone ?? null,
    );
    return {
      pricing,
      quote: { book, bundleId, lines, window, context, minutes },
    };
  }

  /**
   * Who can take the selection: one staff member for all of it, or a staff member per line
   * when a stage has several lines (they need different staff), with their prices.
   */
  private selectionStaff(
    directory: BookingStaff[],
    selected: readonly { id: string }[],
    quote: BookingSelectionQuote,
    requested: readonly (string | null)[],
  ) {
    const coverableBySingle = this.singleStaffOptions(
      directory,
      selected,
      quote,
    );
    // The guest picks only their own masters; two of their services in a stage need two. Places
    // of one resource service are one group: the cabinet names the first one.
    const groups = new Map(
      quote.lines
        .filter((line) => line.clientShare)
        .map((line) => [personGroup(line), line.stage]),
    );
    const perLine = hasSharedStage([...groups.values()]);
    const staffByService = this.staffByService(directory, selected, quote);
    return {
      availableStaff: perLine ? [] : coverableBySingle,
      staffByService,
      canAssignStaff: this.canAssignStaff(
        staffByService,
        quote.lines,
        requested,
      ),
      staffSelection: perLine
        ? StaffSelectionMode.PER_SERVICE
        : coverableBySingle.length
          ? StaffSelectionMode.SINGLE
          : StaffSelectionMode.NONE,
    };
  }

  /** Staff who perform every selected service, priced for the whole visit. */
  private singleStaffOptions(
    directory: BookingStaff[],
    selected: readonly { id: string }[],
    quote: BookingSelectionQuote,
  ): BookingStaffOption[] {
    return directory
      .filter((member) => {
        const performed = new Set(
          member.staffServices.map((item) => item.serviceId),
        );
        return selected.every((service) => performed.has(service.id));
      })
      .map((member) =>
        this.staffOption(
          member,
          staffVisitPrice(
            quote.book,
            quote.bundleId,
            quote.lines,
            member.id,
            quote.window,
            quote.context,
            quote.minutes,
          ),
        ),
      );
  }

  /** Staff who perform each selected service, priced for that line. */
  private staffByService(
    directory: BookingStaff[],
    selected: readonly { id: string }[],
    quote: BookingSelectionQuote,
  ): BookingServiceStaff[] {
    return selected.map((service, index) => ({
      serviceId: service.id,
      availableStaff: directory
        .filter((member) =>
          member.staffServices.some((entry) => entry.serviceId === service.id),
        )
        .map((member) =>
          this.staffOption(
            member,
            staffLinePrice(
              quote.book,
              quote.bundleId,
              quote.lines,
              quote.lines.findIndex(
                (line) => line.service === index && line.clientShare,
              ),
              member.id,
              quote.window,
              quote.context,
              quote.minutes,
            ),
          ),
        ),
    }));
  }

  /** A complete team for every line, guests included, among the staff the request allows. */
  private canAssignStaff(
    staffByService: BookingServiceStaff[],
    lines: readonly PartyLine[],
    requested: readonly (string | null)[],
  ): boolean {
    const candidates = lines.map((line, index) => {
      const entry = staffByService[line.service];
      const staffId = requested[index];
      const available = entry.availableStaff.filter(
        (member) => !staffId || member.id === staffId,
      );
      if (staffId && !available.length)
        throw new AppException(
          ErrorCode.BOOKING_STAFF_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return {
        itemId: String(index),
        stage: line.stage,
        staffIds: available.map((member) => member.id),
      };
    });
    return assignStaff(candidates) !== null;
  }

  /**
   * Catalog prices of the visit day (the location today without a start), before rules, with the
   * extra for guests; an hourly line costs its hour price for its length.
   */
  private totalListPrice(
    { book, bundleId, lines, window }: BookingSelectionQuote,
    lengths: readonly number[],
  ): Prisma.Decimal {
    const priceDate = window.visit?.date ?? book.today;
    const linePrice = (serviceId: string, minutes: number, people: number) => {
      const base =
        book.basePriceAt(serviceId, priceDate) +
        book.guestExtra(serviceId, people);
      return book.isHourly(serviceId)
        ? RangeUnitsCalculator.perHour(base, minutes)
        : base;
    };
    return MoneyUtils.fromMinor(
      (bundleId === null ? null : book.fixedPriceAt(bundleId, priceDate)) ??
        lines.reduce(
          (sum, line, index) =>
            sum + linePrice(line.serviceId, lengths[index], line.people),
          0,
        ),
    );
  }

  private staffOption(
    { id, name }: { id: string; name: string },
    { min, max }: PriceRange,
  ): BookingStaffOption {
    return {
      id,
      name,
      price: MoneyUtils.fromMinor(min),
      priceTo: MoneyUtils.fromMinor(max),
    };
  }

  /**
   * Pricing facts of an online guest; null when nothing can discount (no promotions, no
   * phone that may carry a client discount).
   */
  private async onlineContext(
    pricing: PricingSession,
    book: PriceBook,
    phone: string | null,
    catalogFloor = false,
  ): Promise<QuoteContext | null> {
    if (book.promotionRules().length === 0 && !phone) return null;
    const context = (await pricing.context())!;
    return catalogFloor ? { ...context, catalogFloor: true } : context;
  }

  /** Online, a promotion not shown as one is the price itself: no old price, no discount. */
  private publicItem(item: ResolvedBookingItem): ResolvedBookingItem {
    const hidden = item.priceAdjustments.some(
      (adjustment) =>
        (adjustment.kind as string) === PriceAdjustmentKind.PROMOTION &&
        adjustment.publicTitle === null,
    );
    if (!hidden) return item;
    return {
      ...item,
      listPrice: item.chargedPrice,
      discountTotal: MoneyUtils.decimal(0),
      priceAdjustments: item.priceAdjustments.filter(
        (adjustment) =>
          (adjustment.kind as string) !== PriceAdjustmentKind.PROMOTION,
      ),
    };
  }

  private async preview(
    locationId: string,
    dto: BookingResolveRequestDto,
    pricing: PricingSession,
    context: QuoteContext | null,
  ) {
    const [selection, location] = await Promise.all([
      this.selection.resolveForBooking(locationId, dto, false),
      // Cached like the preview prices; the rule is read with the timezone.
      this.locationService.getBookingSettings(locationId),
    ]);
    const scheduled = await this.scheduling.schedule({
      locationId,
      bundleId: selection.bundleId,
      pricing,
      services: selection.services,
      startAt: TimeUtils.localToUtc(dto.startAt!, location.timezone),
      requestedStaffId: dto.staffId,
      staffAssignments: dto.staffAssignments,
      timezone: location.timezone,
      manualItems: [],
      staffRule: location.anyStaffRule,
      customEndAt: dto.endAt
        ? TimeUtils.localToUtc(dto.endAt, location.timezone)
        : null,
      pricingContext: context,
    });
    return {
      items: scheduled.items.map((item) => this.publicItem(item)),
      promoCode: scheduled.promoCode,
    };
  }
}

/**
 * Online a company is at most PUBLIC_PARTY_MAX people: service limits are capped, bigger
 * bundles are booked only in the cabinet. The cabinet sees every service's own limit.
 * Group services are sold only while the location holds group sessions.
 */
function onlineCatalog(
  catalog: BookingServiceCatalog,
  groupsEnabled: boolean,
): BookingServiceCatalog {
  const services = (list: BookingServiceCatalog['services']) =>
    list
      .filter((service) => groupsEnabled || service.kind !== ServiceKind.GROUP)
      .map((service) => ({
        ...service,
        maxPartySize:
          service.maxPartySize === null
            ? null
            : Math.min(service.maxPartySize, PUBLIC_PARTY_MAX),
      }));
  const bundles = (list: BookingServiceCatalog['bundles']) =>
    list.filter((bundle) => (bundle.people ?? 1) <= PUBLIC_PARTY_MAX);
  return {
    categories: catalog.categories
      .map((category) => ({
        ...category,
        services: services(category.services),
        bundles: bundles(category.bundles),
      }))
      .filter(({ services, bundles }) => services.length + bundles.length > 0),
    services: services(catalog.services),
    bundles: bundles(catalog.bundles),
  };
}
