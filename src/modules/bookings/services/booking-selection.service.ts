import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Location,
  OrderItemType,
  Prisma,
  BookingExecutionMode as PrismaBookingExecutionMode,
  ServiceKind,
  StaffKind,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { lineStaffRequest } from '../../calendar/rules/line-staff-request.js';
import {
  assertDenseStages,
  stageIntervals,
} from '../../calendar/rules/stage-layout.js';
import {
  assertLinesAllowed,
  clientShares,
  partyModeOf,
  planLines,
} from '../../calendar/rules/booking-lines.js';
import { LinePartyMode } from '../../calendar/enums/line-party-mode.enum.js';
import { priceLine, sumPrices } from '../../../shared/money/line-pricing.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ProductPricingLineView } from '../../orders/interfaces/product-pricing-line-view.interface.js';
import { BonusPaymentUnavailableReason } from '../../loyalty/enums/bonus-payment-unavailable-reason.enum.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { PromotionChannel } from '../../pricing/engine/enums/promotion-channel.enum.js';
import { mergePromoCodeResults } from '../../pricing/engine/promo-code-merge.js';
import { LineDiscountChoice } from '../../pricing/engine/interfaces/line-discount-choice.interface.js';
import { PromoCodeResult } from '../../pricing/engine/interfaces/promo-code-result.interface.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { PricingMode } from '../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../pricing/enums/quote-subject-kind.enum.js';
import { PricingFacade } from '../../pricing/pricing.facade.js';
import { PricingSession } from '../../pricing/session/pricing-session.js';
import { ServicePriceRequest } from '../../pricing/interfaces/service-price-request.interface.js';
import { ServicePriceQuote } from '../../pricing/interfaces/service-price-quote.interface.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { BookingPricingRequestDto } from '../dto/booking-pricing-request.dto.js';
import { ManualBookingItemDto } from '../dto/manual-booking-item.dto.js';
import { BookingPricingAccess } from '../interfaces/booking-pricing-access.interface.js';
import { BookingPricingLine } from '../interfaces/booking-pricing-line.interface.js';
import { BookingPricingResult } from '../interfaces/booking-pricing-result.interface.js';
import { BookingSelectionRequest } from '../interfaces/booking-selection-request.interface.js';
import { ResolvedBookingSelection } from '../interfaces/resolved-booking-selection.interface.js';
import { repeatedDiscountChoice } from '../rules/booking-discount-choice.rules.js';
import {
  assertSessionSelection,
  assertSingleSelectionKind,
} from '../rules/booking-selection.rules.js';
import {
  assertSeatsAllowed,
  sessionMinutes,
} from '../rules/group-participant.rules.js';
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { GroupSeatsService } from './write/group-seats.service.js';
import { visitTimeAt } from '../rules/booking-visit-time.rules.js';
import {
  assertPeopleAllowed,
  chosenDurations,
  lineDuration,
} from '../../services/rules/booking-line.rules.js';
import { LineDurationChannel } from '../../services/enums/line-duration-channel.enum.js';
import { lineSpan } from '../rules/line-span.rules.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { BookingLineStaffSource } from '../enums/booking-line-staff-source.enum.js';
import { BookingTeamRequest } from '../interfaces/booking-team-request.interface.js';
import { BookingReadService } from './read/booking-read.service.js';
import { BookingSchedulingService } from './booking-scheduling.service.js';
import { BookingAbonementService } from './booking-abonement.service.js';
import { AbonementLineChoice } from '../../pricing/engine/interfaces/abonement-line-choice.interface.js';
import { AbonementChoiceMode } from '../../pricing/engine/enums/abonement-choice-mode.enum.js';
import {
  abonementChoiceMap,
  repeatedAbonementChoice,
  requestedAbonementChoice,
} from '../rules/booking-abonement-choice.rules.js';
import { BookingItemChoiceRow } from '../interfaces/booking-item-choice-row.interface.js';

@Injectable()
export class BookingSelectionService {
  constructor(
    private readonly locationService: LocationService,
    private readonly serviceCatalog: ServiceCatalogFacade,
    private readonly orders: OrdersFacade,
    private readonly pricing: PricingFacade,
    private readonly bookings: BookingReadService,
    private readonly scheduling: BookingSchedulingService,
    private readonly staff: StaffService,
    private readonly abonements: BookingAbonementService,
    private readonly loyalty: LoyaltyFacade,
    private readonly sessions: GroupSessionsFacade,
    private readonly seats: GroupSeatsService,
  ) {}

  /**
   * Price preview of the booking page, the widget and the booking dialog (cabinet), with
   * promotions and the client discount (docs/pricing-stage4-api.md). Online, a promotion not
   * shown as one is just a lower price: no discount, list price or label.
   */
  async price(
    locationId: string,
    dto: BookingPricingRequestDto,
    access: BookingPricingAccess = { cabinet: false },
  ): Promise<BookingPricingResult> {
    const location = await this.locationService.findById(locationId);
    if (!location) {
      throw new AppException(
        ErrorCode.BOOKING_BUSINESS_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }

    const selection = this.hasServiceSelection(dto)
      ? await this.resolveForPricing(locationId, dto, access)
      : null;
    // Surcharges and promotions look at the visit start; without one the preview has none.
    const startAt =
      selection?.session?.startAt ??
      (dto.startAt
        ? TimeUtils.localToUtc(dto.startAt, location.timezone)
        : null);
    // Abonements and bonuses are personal: the cabinet sees abonements, a guest only with a
    // token of the phone.
    const guestVerified =
      !access.cabinet &&
      (access.trusted !== undefined ||
        (await this.abonements.phoneTokenMatches(
          access.phoneToken,
          dto.clientPhone,
          location.brandId,
        )));
    const withAbonements =
      selection !== null && (access.cabinet || guestVerified);
    const stored =
      selection && access.cabinet && dto.bookingId
        ? await this.bookings.findDiscountChoices(locationId, dto.bookingId)
        : [];
    // One session prices the services and the products: one snapshot, one read of the client
    // and the promotion uses.
    const pricing = this.pricing.open(locationId, PricingMode.PREVIEW, {
      kind: QuoteSubjectKind.VISIT,
      channel: access.cabinet
        ? PromotionChannel.ADMIN
        : PromotionChannel.ONLINE,
      visitStartAt: startAt,
      clientId:
        (access.cabinet ? dto.clientId : access.trusted?.clientId) ?? null,
      phone: access.trusted?.phone ?? dto.clientPhone ?? null,
      promoCode: dto.promoCode ?? null,
      choice:
        selection && access.cabinet
          ? this.discountChoices(dto, selection, stored)
          : undefined,
      abonements: withAbonements,
      abonementChoice:
        selection && withAbonements
          ? this.abonementChoices(dto, selection, stored, access.cabinet)
          : undefined,
      bookingId: access.cabinet ? (dto.bookingId ?? null) : null,
    });
    const priced = selection
      ? await this.priceServiceLines(
          pricing,
          locationId,
          location,
          selection,
          this.lineItems(dto, selection, access.cabinet),
          dto,
          startAt,
          access,
        )
      : { lines: [], promoCode: null, listTotal: new Prisma.Decimal(0) };
    const serviceLines = priced.lines;
    const products = await this.priceProductLines(
      pricing,
      dto,
      priced.listTotal,
      access,
    );
    const productLines = products.lines;
    const serviceTotals = sumPrices(serviceLines);
    const productTotals = sumPrices(productLines);
    const totals = sumPrices([...serviceLines, ...productLines]);
    const bonusMaxAmount = guestVerified
      ? await this.bonusMaxAmount(
          location.brandId,
          await pricing.clientId(),
          serviceTotals.totalAmount,
          productTotals.totalAmount,
        )
      : null;

    return {
      currency: location.currency,
      bundleId: selection?.bundleId ?? null,
      bundleTitle: selection?.bundleTitle ?? null,
      serviceTotal: serviceTotals.totalAmount,
      productTotal: productTotals.totalAmount,
      ...totals,
      items: [...serviceLines, ...productLines],
      // A code that applies only to products counts too (docs/pricing-stage7-api.md).
      promoCode: mergePromoCodeResults(priced.promoCode, products.promoCode),
      bonusMaxAmount,
      cabinet: access.cabinet,
    };
  }

  /** The bonus hint of the booking page: null without the program or bonuses on the balance. */
  private async bonusMaxAmount(
    brandId: string,
    clientId: string | null,
    services: Prisma.Decimal,
    products: Prisma.Decimal,
  ): Promise<number | null> {
    if (!clientId) return null;
    const info = await this.loyalty.bonusPaymentInfo(brandId, clientId, {
      services,
      products,
    });
    return info.balance > 0 &&
      info.reason !== BonusPaymentUnavailableReason.PROGRAM_DISABLED
      ? info.maxAmount
      : null;
  }

  /**
   * The lines of a selection (docs/booking-party-api.md). A bundle and online services are laid
   * out by `buildLines` for `partySize`; the cabinet sends its lines with their stages, the
   * first line of a service in a stage is the contact's. `cabinet`: no online party limit.
   */
  async resolveForBooking(
    locationId: string,
    dto: BookingSelectionRequest,
    cabinet: boolean,
  ): Promise<ResolvedBookingSelection> {
    if (dto.groupSessionId)
      return this.resolveSession(locationId, dto.groupSessionId, dto, cabinet);
    assertSingleSelectionKind(dto);
    const channel: LineDurationChannel = cabinet
      ? LineDurationChannel.CABINET
      : LineDurationChannel.ONLINE;
    return dto.bundleId
      ? this.resolveBundle(locationId, dto.bundleId, dto, cabinet, channel)
      : this.resolveServices(locationId, dto, cabinet, channel);
  }

  /**
   * Seats in a group session (docs/companies-groups-tech.md, 6.2): one line of its service with
   * the people on it. A guest books only a session open online.
   */
  private async resolveSession(
    locationId: string,
    sessionId: string,
    dto: BookingSelectionRequest,
    cabinet: boolean,
  ): Promise<ResolvedBookingSelection> {
    const session = await this.sessions.forBooking(locationId, sessionId);
    assertSessionSelection(dto, session.serviceId);
    await this.seats.assertOpen(session, !cabinet);
    const [service] = await this.serviceCatalog.resolveServicesForBooking(
      locationId,
      [session.serviceId],
    );
    const people = dto.partySize ?? 1;
    assertSeatsAllowed(people, service.seatsPerBooking, cabinet);
    return {
      bundleId: null,
      bundleTitle: null,
      session,
      services: [
        {
          ...service,
          durationMinutes: sessionMinutes(session),
          bufferMinutes: 0,
          stage: 0,
          clientShare: true,
          people,
        },
      ],
    };
  }

  /** A bundle laid out by `planLines` for the party: its services with their stages and guests. */
  private async resolveBundle(
    locationId: string,
    bundleId: string,
    dto: BookingSelectionRequest,
    cabinet: boolean,
    channel: LineDurationChannel,
  ): Promise<ResolvedBookingSelection> {
    const bundle = await this.serviceCatalog.resolveBundleForBooking(
      locationId,
      bundleId,
    );
    if (bundle.items.length === 0)
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const lines = planLines({
      services: bundle.items.map((item) => item.service),
      bundle: {
        people: bundle.people,
        together: bundle.executionMode === PrismaBookingExecutionMode.PARALLEL,
      },
      partySize: dto.partySize,
      cabinet,
    });
    // A bundle holds no hourly service: any length named for it is an error.
    chosenDurations(
      new Map(bundle.items.map((item) => [item.service.id, item.service])),
      this.requestedDurations(dto),
      channel,
    );
    return {
      bundleId: bundle.id,
      bundleTitle: bundle.title,
      session: null,
      services: lines.map((line) => {
        const { service } = bundle.items[line.service];
        return {
          id: service.id,
          title: service.title,
          durationMode: service.durationMode,
          durationMinutes: lineDuration(service, undefined, channel),
          bufferMinutes: service.bufferMinutes,
          stage: line.stage,
          clientShare: line.clientShare,
          people: line.people,
        };
      }),
    };
  }

  /**
   * Services of the request: the cabinet's explicit lines with their stages and lengths, else the services laid out by
   * `planLines` for the party with the chosen lengths of hourly ones.
   */
  private async resolveServices(
    locationId: string,
    dto: BookingSelectionRequest,
    cabinet: boolean,
    channel: LineDurationChannel,
  ): Promise<ResolvedBookingSelection> {
    // The cabinet's items are lines; online they are the services, laid out for the party like
    // serviceIds, each with its length and abonement choice.
    const items = this.manualItems(dto);
    const manualItems = cabinet ? items : [];
    // Explicit lines carry their people and lengths themselves: a party size or durations with
    // them would be lost. Online items carry the lengths.
    if (
      (manualItems.length > 0 && (dto.partySize ?? 1) > 1) ||
      (items.length > 0 && dto.durations?.length)
    )
      throw new AppException(
        ErrorCode.BOOKING_SELECTION_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    const serviceIds = items.length
      ? items.map((item) => item.serviceId)
      : dto.serviceIds?.length
        ? dto.serviceIds
        : dto.serviceId
          ? [dto.serviceId]
          : [];
    if (serviceIds.length === 0)
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );

    const services = await this.serviceCatalog.resolveServicesForBooking(
      locationId,
      serviceIds,
    );
    if (services.some((service) => service.kind === ServiceKind.GROUP))
      throw new AppException(
        ErrorCode.GROUP_SERVICE_NEEDS_SESSION,
        HttpStatus.BAD_REQUEST,
      );
    const lines = manualItems.length
      ? this.manualLines(manualItems, services)
      : planLines({
          services,
          bundle: null,
          partySize: dto.partySize,
          cabinet,
        });
    if (manualItems.length) {
      assertDenseStages(lines.map((line) => line.stage));
      assertLinesAllowed(lines, services, cabinet);
    }
    const chosen = chosenDurations(
      new Map(services.map((service) => [service.id, service])),
      this.requestedDurations(dto),
      channel,
    );
    return {
      bundleId: null,
      bundleTitle: null,
      session: null,
      services: lines.map((line) => {
        const service = services[line.service];
        return {
          ...service,
          durationMinutes: items.length
            ? lineDuration(
                service,
                items[line.service].durationMinutes,
                channel,
              )
            : (chosen.get(service.id) ?? service.durationMinutes),
          stage: line.stage,
          clientShare: line.clientShare,
          people: line.people,
        };
      }),
    };
  }

  /** Lengths the request chose for hourly services of a new visit. */
  private requestedDurations(
    dto: BookingSelectionRequest,
  ): { key: string; minutes: number }[] | undefined {
    return dto.durations?.map((entry) => ({
      key: entry.serviceId,
      minutes: entry.minutes,
    }));
  }

  /**
   * The cabinet's lines in their order: a stage each when not named, whose by `clientShares`,
   * guests of a resource line checked against its service (docs/resources-rental-tech.md, 6).
   * `services` go in the order of the items.
   */
  private manualLines(
    items: readonly ManualBookingItemDto[],
    services: readonly {
      id: string;
      performerKind: StaffKind;
      peopleMax: number | null;
    }[],
  ) {
    const lines = items.map((item, index) => ({
      service: index,
      serviceId: item.serviceId,
      stage: item.stage ?? index,
    }));
    const shares = clientShares(
      lines,
      new Set(
        services
          .filter((service) => partyModeOf(service) === LinePartyMode.PLACES)
          .map((service) => service.id),
      ),
    );
    return lines.map((line, index) => ({
      ...line,
      clientShare: shares[index],
      people: this.itemPeople(items[index], services[index]),
    }));
  }

  /**
   * The selection of a preview. Editing a bundle visit (cabinet, bookingId) the bundle may come
   * with services added to it: `items` are then the services outside the bundle, after it.
   */
  private async resolveForPricing(
    locationId: string,
    dto: BookingPricingRequestDto,
    access: BookingPricingAccess,
  ): Promise<ResolvedBookingSelection> {
    if (!dto.bundleId || !dto.items?.length)
      return this.resolveForBooking(locationId, dto, access.cabinet);
    if (
      !access.cabinet ||
      !dto.bookingId ||
      dto.serviceIds?.length ||
      dto.serviceId
    )
      throw new AppException(
        ErrorCode.BOOKING_SELECTION_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    const bundle = await this.resolveForBooking(
      locationId,
      { bundleId: dto.bundleId },
      true,
    );
    const outside = await this.serviceCatalog.resolveServicesForBooking(
      locationId,
      dto.items.map((item) => item.serviceId),
    );
    const byId = new Map(outside.map((service) => [service.id, service]));
    // The added services follow the bundle, a new stage each, as PUT addItems places them.
    const nextStage =
      Math.max(...bundle.services.map((service) => service.stage)) + 1;
    return {
      ...bundle,
      services: [
        ...bundle.services,
        ...dto.items.map((item, index) => {
          const service = byId.get(item.serviceId);
          if (!service)
            throw new AppException(
              ErrorCode.BOOKING_SERVICE_NOT_FOUND,
              HttpStatus.NOT_FOUND,
            );
          return {
            id: service.id,
            title: service.title,
            durationMode: service.durationMode,
            durationMinutes: lineDuration(
              service,
              item.durationMinutes,
              LineDurationChannel.CABINET,
            ),
            bufferMinutes: service.bufferMinutes,
            outsideBundle: true,
            stage: nextStage + index,
            clientShare: true,
            people: this.itemPeople(item, service),
          };
        }),
      ],
    };
  }

  /**
   * Preview: prices come through the cache, nothing is stored. Each line is priced with the
   * staff member the request names for it, else the one booking creation would assign
   * (previewTeam), and the surcharges of the visit start.
   */
  private async priceServiceLines(
    pricing: PricingSession,
    locationId: string,
    location: Location,
    selection: ResolvedBookingSelection,
    manualItems: readonly (ManualBookingItemDto | undefined)[],
    dto: BookingPricingRequestDto,
    startAt: Date | null,
    access: BookingPricingAccess,
  ): Promise<{
    lines: BookingPricingLine[];
    promoCode: PromoCodeResult | null;
    /** Σ listPrice of the services: the visit total product promotions compare with. */
    listTotal: Prisma.Decimal;
  }> {
    // One snapshot ranks the staff and quotes the lines, as on creation.
    const context = await pricing.context();
    const team = await this.previewTeam(
      pricing,
      locationId,
      location,
      selection,
      manualItems,
      dto,
      startAt,
      context,
      access,
    );
    const staffNames = await this.staff.namesByIds(
      [...new Set(team.staffIds)].filter((id): id is string => id !== null),
    );
    const { lines, promoCode } = await pricing.quoteServices({
      bundleId: selection.bundleId,
      lines: this.quoteLines(selection, team.staffIds, manualItems, startAt),
      visit: startAt ? visitTimeAt(startAt, location.timezone) : null,
    });
    const items = selection.services.map((service, index) =>
      this.previewLine(service, lines[index], access, {
        staffId: team.staffIds[index],
        source: team.source[index],
        names: staffNames,
      }),
    );
    return {
      lines: items,
      promoCode,
      listTotal: lines.reduce(
        (sum, line) => sum.plus(line.listPrice),
        new Prisma.Decimal(0),
      ),
    };
  }

  /** The quote input of each service line: hourly lines by their span from the stage starts as creation lays them. */
  private quoteLines(
    selection: ResolvedBookingSelection,
    staffIds: readonly (string | null)[],
    manualItems: readonly (ManualBookingItemDto | undefined)[],
    startAt: Date | null,
  ): ServicePriceRequest['lines'] {
    const starts = startAt
      ? stageIntervals(
          selection.services.map((service) => ({
            stage: service.stage,
            serviceMinutes: service.durationMinutes,
            bufferMinutes: service.bufferMinutes,
          })),
          startAt,
          null,
        )
      : null;
    return selection.services.map((service, index) => {
      const customPrice = manualItems[index]?.customPrice;
      return {
        serviceId: service.id,
        staffId: staffIds[index],
        customPrice:
          customPrice == null ? null : new Prisma.Decimal(customPrice),
        ...(starts
          ? {
              span: lineSpan({
                startAt: starts[index].startAt,
                serviceDuration: service.durationMinutes,
              }),
            }
          : { minutes: service.durationMinutes }),
        people: service.people,
        ...(service.outsideBundle && { outsideBundle: true }),
        ...(!service.clientShare && { clientShare: false }),
      };
    });
  }

  /** A priced service line of the preview. Online, a promotion not shown as one is the price itself. */
  private previewLine(
    service: ResolvedBookingSelection['services'][number],
    price: ServicePriceQuote['lines'][number],
    access: BookingPricingAccess,
    staff: {
      staffId: string | null;
      source: BookingLineStaffSource;
      names: ReadonlyMap<string, string>;
    },
  ): BookingPricingLine {
    const quantity = new Prisma.Decimal(1);
    const hidden =
      !access.cabinet &&
      price.discount !== null &&
      price.discount.publicTitle === null;
    return {
      type: OrderItemType.SERVICE,
      catalogItemId: service.id,
      title: service.title,
      sku: null,
      unit: null,
      quantity,
      ...(hidden
        ? priceLine(quantity, price.chargedPrice, price.customPrice)
        : priceLine(
            quantity,
            price.listPrice,
            price.customPrice,
            price.discountTotal,
          )),
      discount: hidden ? null : price.discount,
      eligible: access.cabinet ? price.eligible : [],
      ineligible: access.cabinet ? price.ineligible : [],
      staffId: staff.staffId,
      staffName: staff.staffId
        ? (staff.names.get(staff.staffId) ?? null)
        : null,
      staffSource: staff.staffId ? staff.source : null,
      abonement: price.abonement,
      abonementOptions: price.abonementOptions,
      abonementChoice: price.abonementChoice,
    };
  }

  /**
   * Staff of each service line for the preview: the one the request names, else the one
   * booking creation assigns with the same request (BookingSchedulingService.assignTeam:
   * the same candidates, availability, ranking and preferred staff), so the preview shows
   * the price the booking gets. Nobody free at the start: the rule ignoring availability
   * (ESTIMATED), creation then refuses that start. Without a start: the rule among all
   * qualified staff (ESTIMATED). No complete team at all, or a named staff member who does
   * not perform the service: lines without a staff member keep the base price, and creation
   * refuses the request.
   */
  private async previewTeam(
    pricing: PricingSession,
    locationId: string,
    location: Location,
    selection: ResolvedBookingSelection,
    manualItems: readonly (ManualBookingItemDto | undefined)[],
    dto: BookingPricingRequestDto,
    startAt: Date | null,
    context: QuoteContext | null,
    access: BookingPricingAccess,
  ): Promise<{
    staffIds: (string | null)[];
    source: BookingLineStaffSource[];
  }> {
    if (selection.session)
      return {
        staffIds: [selection.session.staffId],
        source: [BookingLineStaffSource.REQUESTED],
      };
    const named = lineStaffRequest(
      selection.services.map((service) => ({
        serviceId: service.id,
        stage: service.stage,
        clientShare: service.clientShare,
      })),
      dto.staffId,
      dto.staffAssignments,
      manualItems,
      !access.cabinet,
    );
    const sourced = (other: BookingLineStaffSource) =>
      named.map((id) => (id ? BookingLineStaffSource.REQUESTED : other));
    if (named.every((id) => id !== null))
      return {
        staffIds: named,
        source: sourced(BookingLineStaffSource.REQUESTED),
      };
    const isCustomTime = access.cabinet && dto.isCustomTime === true;
    const request: BookingTeamRequest = {
      locationId,
      bundleId: selection.bundleId,
      services: selection.services,
      pricing,
      startAt,
      requestedStaffId: dto.staffId,
      staffAssignments: dto.staffAssignments,
      timezone: location.timezone,
      manualItems,
      customEndAt:
        isCustomTime && dto.endAt
          ? TimeUtils.localToUtc(dto.endAt, location.timezone)
          : null,
      allowConflicts: isCustomTime,
      onlineOnly: !access.cabinet,
      preferredStaffId: access.ownStaffId,
      preferredStaffIds: dto.preferredStaffIds,
      staffRule: location.anyStaffRule,
      pricingContext: context,
    };
    const assigned = await this.assignTeam(request);
    if (assigned && startAt)
      return {
        staffIds: assigned,
        source: sourced(BookingLineStaffSource.ASSIGNED),
      };
    const estimated =
      assigned ??
      (startAt && !isCustomTime
        ? await this.assignTeam({ ...request, allowConflicts: true })
        : null);
    return {
      staffIds: estimated ?? named,
      source: sourced(BookingLineStaffSource.ESTIMATED),
    };
  }

  /** The team, or null when creation would refuse the request for its staff or interval. */
  private async assignTeam(
    request: BookingTeamRequest,
  ): Promise<string[] | null> {
    try {
      return await this.scheduling.assignTeam(request);
    } catch (error) {
      if (
        error instanceof AppException &&
        (error.errorCode === ErrorCode.BOOKING_STAFF_NOT_FOUND.code ||
          error.errorCode === ErrorCode.BOOKING_INVALID_INTERVAL.code)
      )
        return null;
      throw error;
    }
  }

  /**
   * Products of the booking window priced in the context of the booking, as the visit order
   * prices them after creation (docs/pricing-stage7-api.md, «Предпросмотр окна записи»): the
   * visit start, the channel by access, the client, the promo code and the picks (cabinet);
   * with bookingId, the confirmed products of its order count in the visit total and its own
   * promotion use is not counted. Discount layer, pick and purchase price are cabinet only.
   */
  private async priceProductLines(
    pricing: PricingSession,
    dto: BookingPricingRequestDto,
    servicesListTotal: Prisma.Decimal,
    access: BookingPricingAccess,
  ): Promise<{
    lines: BookingPricingLine[];
    promoCode: PromoCodeResult | null;
  }> {
    const products = dto.products ?? [];
    if (products.length === 0) return { lines: [], promoCode: null };
    // The session prices them in the context of the booking: the edited one (its booking
    // period counts from the day it was made) or the new one.
    const { lines, quote } = await this.orders.priceVisitProducts(
      pricing,
      {
        bookingId: access.cabinet ? (dto.bookingId ?? null) : null,
        servicesListTotal,
      },
      products.map((product) =>
        access.cabinet ? product : { ...product, promotion: undefined },
      ),
      {
        canReadPurchaseCost:
          access.cabinet && access.canReadPurchaseCost === true,
      },
    );
    return {
      lines: lines.map((line) => this.productLine(line, access.cabinet)),
      promoCode: quote.promoCode,
    };
  }

  private productLine(
    line: ProductPricingLineView,
    cabinet: boolean,
  ): BookingPricingLine {
    const { price } = line;
    return {
      type: OrderItemType.PRODUCT,
      catalogItemId: line.productId,
      title: line.title,
      sku: line.sku,
      unit: line.unit,
      quantity: line.quantity,
      listUnitPrice: price.listUnitPrice,
      listLineTotal: price.listLineTotal,
      customUnitPrice: price.customUnitPrice,
      unitPrice: price.unitPrice,
      lineSubtotal: price.lineSubtotal,
      discountTotal: price.discountTotal,
      lineTotal: price.lineTotal,
      discount: price.discount,
      eligible: cabinet ? price.eligible : [],
      ineligible: cabinet ? price.ineligible : [],
      adjustments: cabinet ? price.adjustments : [],
      promotion: cabinet ? line.promotion : null,
      lastPurchaseUnitCost: cabinet ? line.lastPurchaseUnitCost : null,
      belowCost: cabinet && line.belowCost,
    };
  }

  /**
   * Discounts picked per line in the booking dialog; a missing one is AUTO. Editing a booking
   * (bookingId), a line without a pick takes the stored pick of the booking item at the same
   * position with the same service, which falls back to the best discount when it no longer
   * applies (docs/pricing-stage5-api.md). Lines are the selected services in order, so a
   * bundle (no items) gets the stored picks too, as the repricing of the booking does.
   */
  private discountChoices(
    dto: BookingPricingRequestDto,
    selection: ResolvedBookingSelection,
    stored: readonly BookingItemChoiceRow[],
  ): Record<number, LineDiscountChoice> | undefined {
    // The booking dialog only: its items are lines.
    const manualItems = this.lineItems(dto, selection, true);
    const choice: Record<number, LineDiscountChoice> = {};
    selection.services.forEach((service, index) => {
      const promotion = manualItems[index]?.promotion;
      const booked = stored[index];
      const picked = promotion
        ? { mode: promotion.mode, ruleId: promotion.ruleId ?? null }
        : booked?.serviceId === service.id
          ? repeatedDiscountChoice(booked)
          : undefined;
      if (picked) choice[index] = picked;
    });
    return Object.keys(choice).length > 0 ? choice : undefined;
  }

  /**
   * Abonements picked per line; a missing one is AUTO, or editing a booking the stored pick of
   * the item at the same position with the same service. Online only AUTO and NONE count.
   */
  private abonementChoices(
    dto: BookingPricingRequestDto,
    selection: ResolvedBookingSelection,
    stored: readonly BookingItemChoiceRow[],
    cabinet: boolean,
  ): Record<number, AbonementLineChoice> | undefined {
    const manualItems = this.lineItems(dto, selection, cabinet);
    return abonementChoiceMap(
      selection.services.map((service, index) => {
        const requested = manualItems[index]?.abonement;
        if (requested)
          return cabinet || requested.mode !== AbonementChoiceMode.ACCOUNT
            ? requestedAbonementChoice(requested)
            : undefined;
        const booked = stored[index];
        return booked?.serviceId === service.id
          ? repeatedAbonementChoice(booked)
          : undefined;
      }),
    );
  }

  /** Guests of a line the cabinet sends: 1..peopleMax of its service. */
  private itemPeople(
    item: ManualBookingItemDto,
    service: { peopleMax: number | null },
  ): number {
    const people = item.people ?? 1;
    assertPeopleAllowed(people, service.peopleMax);
    return people;
  }

  private manualItems(dto: BookingSelectionRequest): ManualBookingItemDto[] {
    return dto.items ?? [];
  }

  /**
   * The requested item of each line: none for the lines of a bundle. Online an item is a service:
   * every line of the service takes it.
   */
  private lineItems(
    dto: BookingSelectionRequest,
    selection: ResolvedBookingSelection,
    cabinet: boolean,
  ): (ManualBookingItemDto | undefined)[] {
    if (!cabinet && !selection.bundleId) {
      const items = this.manualItems(dto);
      return selection.services.map((service) =>
        items.find((item) => item.serviceId === service.id),
      );
    }
    if (!selection.bundleId) return this.manualItems(dto);
    const bundleLines = selection.services.filter(
      (service) => !service.outsideBundle,
    ).length;
    return [
      ...new Array<undefined>(bundleLines).fill(undefined),
      ...this.manualItems(dto),
    ];
  }

  private hasServiceSelection(dto: BookingSelectionRequest): boolean {
    return Boolean(
      dto.groupSessionId ||
      dto.bundleId ||
      dto.serviceId ||
      dto.serviceIds?.length ||
      dto.items?.length,
    );
  }
}
