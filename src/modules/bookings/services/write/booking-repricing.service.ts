import { HttpStatus, Injectable } from '@nestjs/common';
import { Booking, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../../location/services/location.service.js';
import { PriceAdjustmentKind } from '../../../pricing/engine/enums/price-adjustment-kind.enum.js';
import { PromoCodeStatus } from '../../../pricing/engine/enums/promo-code-status.enum.js';
import { PromotionChannel } from '../../../pricing/engine/enums/promotion-channel.enum.js';
import { LineDiscountChoice } from '../../../pricing/engine/interfaces/line-discount-choice.interface.js';
import { ServiceLinePrice } from '../../../pricing/interfaces/service-line-price.interface.js';
import { PromoCodeResult } from '../../../pricing/engine/interfaces/promo-code-result.interface.js';
import { mergePromoCodeResults } from '../../../pricing/engine/promo-code-merge.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PricingMode } from '../../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../../pricing/enums/quote-subject-kind.enum.js';
import { PricingFacade } from '../../../pricing/pricing.facade.js';
import { PricingSession } from '../../../pricing/session/pricing-session.js';
import { UpdateBookingItemPriceDto } from '../../dto/update-booking-item-price.dto.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingRepricingMode } from '../../enums/booking-repricing-mode.enum.js';
import { BookingItemDiscountChoice } from '../../interfaces/booking-item-discount-choice.interface.js';
import { BookingRepricingRequest } from '../../interfaces/booking-repricing-request.interface.js';
import { BookingRepricing } from '../../interfaces/booking-repricing.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { byItemOrder } from '../../rules/booking-item-order.rules.js';
import {
  discountChoiceHeld,
  promotionChannelOf,
  repeatedDiscountChoice,
  storedDiscountChoice,
} from '../../rules/booking-discount-choice.rules.js';
import { servicesTotal } from '../../rules/booking-services-total.rules.js';
import { visitTimeAt } from '../../rules/booking-visit-time.rules.js';
import { lineSpan } from '../../rules/line-span.rules.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import {
  abonementChoiceMap,
  repeatedAbonementChoice,
  requestedAbonementChoice,
  storedAbonement,
} from '../../rules/booking-abonement-choice.rules.js';
import { BookingAbonementService } from '../booking-abonement.service.js';
import { isNewItem } from '../../rules/booking-composition.rules.js';
import { BookingComposition } from '../../interfaces/booking-composition.interface.js';

/** A visit that is over keeps its prices and its abonements. */
const FINISHED: readonly string[] = [
  BookingStatus.COMPLETED,
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

/**
 * New prices of an existing booking (docs/pricing-stage4-api.md, docs/pricing-stage5-api.md),
 * always at the final staff and time of its items, so a move in the same request counts:
 * - a cabinet edit re-prices the items whose discount is picked again, every item when the
 *   promo code changes (or the booking is a bundle, priced as a whole), and every item with
 *   pricing RECALCULATE (checked against expectedTotal);
 * - a client moving the booking re-prices every item by the rules it was booked with.
 * Custom prices stay; a stored discount pick is applied again and reset to AUTO when its
 * discount no longer applies. The other items keep their layers; rule edits never touch
 * stored prices.
 */
@Injectable()
export class BookingRepricingService {
  constructor(
    private readonly pricing: PricingFacade,
    private readonly locations: LocationService,
    private readonly orders: OrdersFacade,
    private readonly abonements: BookingAbonementService,
  ) {}

  /**
   * A cabinet edit (PUT bookings/:id). `items` are at their final staff and time, `clientId`
   * is the client the edit leaves on the booking. Null when the edit changes no price. With a
   * `composition` the added services and the kept services of a broken bundle are priced, the
   * rest keep their prices, and the total of the visit is checked against expectedTotal.
   */
  async plan(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    items: BookingWithItems['items'] = old.items,
    clientId: string | null = old.clientId,
    composition: BookingComposition | null = null,
  ): Promise<BookingRepricing | null> {
    const recalculate = dto.pricing === BookingRepricingMode.RECALCULATE;
    const patches = new Map(
      (dto.items ?? []).map((patch) => [patch.id, patch]),
    );
    const picked = (dto.items ?? []).some((patch) => patch.promotion);
    const promoCode =
      dto.promoCode !== undefined ? (dto.promoCode ?? null) : old.promoCode;
    const codeChanged = promoCode !== old.promoCode;
    const finished = FINISHED.includes(old.status);
    const abonementPicked = (dto.items ?? []).some((patch) => patch.abonement);
    if (finished && abonementPicked)
      throw new AppException(
        ErrorCode.BOOKING_REPRICE_COMPLETED,
        HttpStatus.BAD_REQUEST,
      );
    // A new pick, another staff member, time or client: the abonements are chosen again
    // (AUTO picks anew, ACCOUNT is checked), and items whose abonement changes are re-priced.
    const abonementsChanged =
      !finished &&
      (abonementPicked ||
        clientId !== old.clientId ||
        items.some((item) => {
          const before = old.items.find((other) => other.id === item.id);
          return (
            !before ||
            before.staffId !== item.staffId ||
            before.startAt.getTime() !== item.startAt.getTime()
          );
        }));
    // A line given a new length (a custom end of an hourly line) or guests is priced for it.
    const lineChanged = new Set(
      items
        .filter((item) => {
          const before = old.items.find((other) => other.id === item.id);
          return (
            before &&
            (before.serviceDuration !== item.serviceDuration ||
              before.people !== item.people)
          );
        })
        .map((item) => item.id),
    );
    // A visit that is over keeps its abonement and the visits it took.
    if (
      finished &&
      items.some((item) => lineChanged.has(item.id) && item.abonementCounterId)
    )
      throw new AppException(
        ErrorCode.BOOKING_REPRICE_COMPLETED,
        HttpStatus.BAD_REQUEST,
      );
    const priced =
      recalculate ||
      picked ||
      codeChanged ||
      composition !== null ||
      lineChanged.size > 0;
    if (!priced && !abonementsChanged) return null;

    // A bundle is priced as a whole: a discount picked on one of its lines takes them all.
    const all = recalculate || codeChanged || (old.bundleId !== null && picked);
    const repricing = await this.reprice(old, {
      items,
      bundleId: composition ? composition.bundleId : undefined,
      channel: PromotionChannel.ADMIN,
      clientId,
      promoCode,
      customPrice: (item) => {
        const patch = patches.get(item.id);
        // A new length or guests have reset the custom price of the composed item already.
        if (!patch || patch.customPrice === undefined) return item.customPrice;
        return patch.customPrice === null
          ? null
          : new Prisma.Decimal(patch.customPrice);
      },
      choice: (item) => {
        const promotion = patches.get(item.id)?.promotion;
        return promotion
          ? { mode: promotion.mode, ruleId: promotion.ruleId ?? null }
          : repeatedDiscountChoice(item);
      },
      repriced: (item) =>
        (priced && all) ||
        Boolean(composition?.pricedIds.has(item.id)) ||
        lineChanged.has(item.id) ||
        Boolean(patches.get(item.id)?.promotion) ||
        Boolean(patches.get(item.id)?.abonement),
      abonementChoice: finished
        ? undefined
        : (item) => {
            const abonement = patches.get(item.id)?.abonement;
            return abonement
              ? requestedAbonementChoice(abonement)
              : repeatedAbonementChoice(item);
          },
      // An unchanged code stays as it was booked, unless everything is recalculated.
      keepPromoCode: !recalculate && !codeChanged,
      expectedTotal:
        recalculate || composition !== null || lineChanged.size > 0
          ? dto.expectedTotal
          : undefined,
    });
    // A move alone of a booking that cannot be priced any more keeps its prices.
    if (!repricing && !priced && !abonementPicked) return null;
    // A move that leaves every abonement as it was changes no price.
    if (repricing && !priced && repricing.itemIds.length === 0) return null;
    // A service deactivated or a bundle edited since booking: there is no current price.
    if (!repricing)
      throw new AppException(
        ErrorCode.BOOKING_REPRICE_UNAVAILABLE,
        HttpStatus.CONFLICT,
      );
    return repricing;
  }

  /**
   * A client moving the booking (`items` at the new time): every item re-priced both ways by
   * the rules the booking was made with - its channel, client, promo code and booking day.
   * A total other than `expectedTotal` (the price of the slot) is 409 PRICE_CHANGED. A booking
   * that cannot be priced any more (service deactivated, bundle edited) moves at its prices:
   * null, and expectedTotal is checked against its current total.
   */
  async planClientMove(
    old: BookingWithItems,
    items: BookingWithItems['items'],
    expectedTotal: string,
  ): Promise<BookingRepricing | null> {
    const repricing = await this.reprice(old, {
      items,
      channel: promotionChannelOf(old.channel),
      clientId: old.clientId,
      promoCode: old.promoCode,
      customPrice: (item) => item.customPrice,
      choice: repeatedDiscountChoice,
      repriced: () => true,
      // The client cannot pick: an abonement that no longer fits gives AUTO.
      abonementChoice: (item) => repeatedAbonementChoice(item, true),
      keepPromoCode: false,
      expectedTotal,
      bookedAt: old.createdAt,
    });
    if (!repricing) {
      const ordered = this.ordered(items);
      this.assertExpectedTotal(
        expectedTotal,
        servicesTotal(ordered),
        ordered,
        ordered.map((item) => item.customPrice ?? item.chargedPrice),
        null,
      );
    }
    return repricing;
  }

  /**
   * A participant follows the session to another time or staff member (`items`): the client pays
   * what was agreed. Only lines going by an abonement are looked at again, as in a client move:
   * one it does not cover any more gets another abonement or a price. Null when nothing changes.
   */
  async planSessionSync(
    old: BookingWithItems,
    items: BookingWithItems['items'],
  ): Promise<BookingRepricing | null> {
    if (!old.items.some((item) => item.abonementCounterId)) return null;
    const repricing = await this.reprice(old, {
      items,
      channel: promotionChannelOf(old.channel),
      clientId: old.clientId,
      promoCode: old.promoCode,
      customPrice: (item) => item.customPrice,
      choice: repeatedDiscountChoice,
      repriced: () => false,
      abonementChoice: (item) => repeatedAbonementChoice(item, true),
      keepPromoCode: true,
    });
    return repricing?.itemIds.length ? repricing : null;
  }

  /**
   * An abonement taken off future items (docs/loyalty-stage3-api.md, section 5): those items
   * are priced again by the current rules of the booking channel as «Без абонемента», the
   * others and the promo code stay. Null when the booking cannot be priced any more.
   */
  async planRelease(
    old: BookingWithItems,
    itemIds: ReadonlySet<string>,
  ): Promise<BookingRepricing | null> {
    return this.reprice(old, {
      items: old.items,
      channel: promotionChannelOf(old.channel),
      clientId: old.clientId,
      promoCode: old.promoCode,
      customPrice: (item) => item.customPrice,
      choice: repeatedDiscountChoice,
      repriced: (item) => itemIds.has(item.id),
      keepPromoCode: true,
    });
  }

  /**
   * What the edit writes to the booking: new layers (with the custom price) of re-priced
   * items, the custom price of the other patched items and the promo code.
   */
  bookingWrite(
    repricing: BookingRepricing | null,
    patches: readonly UpdateBookingItemPriceDto[] = [],
    composition: BookingComposition | null = null,
  ): Pick<Prisma.BookingUpdateInput, 'items' | 'promoCode' | 'bundle'> {
    const repriced = new Set(repricing?.itemIds ?? []);
    const updates = repricing?.itemUpdates ?? [];
    // Services added to a bundle that is gone are separate services now.
    const unbundled = new Set(composition?.unbundledIds ?? []);
    const update = [
      ...patches
        .filter((patch) => !repriced.has(patch.id))
        .map((patch) => ({
          where: { id: patch.id },
          data: {
            customPrice: patch.customPrice,
            ...(unbundled.has(patch.id) && { outsideBundle: false }),
          },
        })),
      ...updates
        .filter((entry) => !isNewItem(entry.where))
        .map((entry) =>
          unbundled.has(entry.where.id)
            ? { ...entry, data: { ...entry.data, outsideBundle: false } }
            : entry,
        ),
      ...[...unbundled]
        .filter(
          (id) =>
            !repriced.has(id) && !patches.some((patch) => patch.id === id),
        )
        .map((id) => ({ where: { id }, data: { outsideBundle: false } })),
    ];
    const create = composition ? this.addedItems(composition, updates) : [];
    return {
      ...((update.length > 0 || create.length > 0) && {
        items: {
          ...(update.length > 0 && { update }),
          ...(create.length > 0 && { create }),
        },
      }),
      ...(repricing && { promoCode: repricing.promoCode }),
      ...(composition?.dissolved && { bundle: { disconnect: true } }),
    };
  }

  /** The added items with their schedule and the price layers the repricing gave them. */
  private addedItems(
    composition: BookingComposition,
    updates: BookingRepricing['itemUpdates'],
  ): Prisma.BookingItemUncheckedCreateWithoutBookingInput[] {
    const priced = new Map(
      updates.map((entry) => [entry.where.id, entry.data]),
    );
    return composition.items.filter(isNewItem).map((item) => {
      const data = priced.get(item.id);
      if (!data) throw new Error(`Added item ${item.id} was not priced`);
      const { priceAdjustments, ...prices } = data;
      return {
        locationId: item.locationId,
        serviceId: item.serviceId,
        staffId: item.staffId,
        sortOrder: item.sortOrder,
        stage: item.stage,
        clientShare: item.clientShare,
        startAt: item.startAt,
        endAt: item.endAt,
        serviceTitle: item.serviceTitle,
        serviceDuration: item.serviceDuration,
        people: item.people,
        staffName: item.staffName,
        staffKind: item.staffKind,
        outsideBundle: item.outsideBundle,
        ...prices,
        priceAdjustments: { create: priceAdjustments.create },
      };
    });
  }

  /**
   * In the write transaction, before the booking row: the limited promotions the new layers use
   * still have room, then the abonements the items go by still have a visit for each of them.
   * Limits before abonements, as a booking create takes them (CLAUDE.md, «Lock order»).
   */
  async holdLimits(
    tx: Prisma.TransactionClient,
    booking: Pick<Booking, 'id' | 'locationId'>,
    repricing: BookingRepricing | null,
  ): Promise<void> {
    if (!repricing) return;
    await repricing.pricing.holdLimits(tx, repricing.ruleIds);
    if (repricing.abonementHold)
      await this.abonements.holdForEdit(
        tx,
        {
          id: booking.id,
          brandId: repricing.abonementHold.brandId,
          clientId: repricing.clientId,
        },
        repricing.abonementHold.items,
      );
  }

  /** Null when the booking cannot be priced now (see PricingFacade.canPrice). */
  private async reprice(
    old: BookingWithItems,
    request: BookingRepricingRequest,
  ): Promise<BookingRepricing | null> {
    const items = this.ordered(request.items);
    const visitStartAt = new Date(
      Math.min(...items.map((item) => item.startAt.getTime())),
    );
    const customPrices = items.map((item) => request.customPrice(item));
    const choices = items.map((item) => request.choice(item));
    const choice: Record<number, LineDiscountChoice> = {};
    choices.forEach((picked, index) => {
      if (picked) choice[index] = picked;
    });
    const abonementChoice = request.abonementChoice;
    const pricing = this.pricing.open(old.locationId, PricingMode.STORE, {
      kind: QuoteSubjectKind.VISIT,
      channel: request.channel,
      visitStartAt,
      clientId: request.clientId,
      promoCode: request.promoCode,
      choice,
      abonements: abonementChoice !== undefined,
      abonementChoice: abonementChoice
        ? abonementChoiceMap(items.map((item) => abonementChoice(item)))
        : undefined,
      bookingId: old.id,
      bookedAt: request.bookedAt,
    });
    const bundleId =
      request.bundleId !== undefined ? request.bundleId : old.bundleId;
    const outside = (item: (typeof items)[number]) =>
      bundleId !== null && item.outsideBundle;
    if (
      !this.pricing.canPrice(
        await pricing.book(),
        bundleId,
        items.filter((item) => !outside(item)).map((item) => item.serviceId),
        items.filter(outside).map((item) => item.serviceId),
      )
    )
      return null;
    const location = await this.locations.getBookingSettings(old.locationId);
    const quote = await pricing.quoteServices({
      bundleId,
      lines: items.map((item, index) => ({
        serviceId: item.serviceId,
        staffId: item.staffId,
        customPrice: customPrices[index],
        span: lineSpan(item),
        people: item.people,
        ...(outside(item) && { outsideBundle: true }),
        ...(!item.clientShare && { clientShare: false }),
      })),
      visit: visitTimeAt(visitStartAt, location.timezone),
    });
    // An item whose abonement comes out different gets the new layers with it.
    const abonementMoved = (item: (typeof items)[number], index: number) =>
      abonementChoice !== undefined &&
      (quote.lines[index].abonement?.counterId ?? null) !==
        (item.abonementCounterId ?? null);
    const isRepriced = (item: (typeof items)[number], index: number) =>
      request.repriced(item) || abonementMoved(item, index);
    if (request.expectedTotal !== undefined) {
      // What the visit will cost: new prices of re-priced items, the rest as stored with
      // the custom price the request gives them.
      const prices = items.map((item, index) =>
        isRepriced(item, index)
          ? (quote.lines[index].customPrice ?? quote.lines[index].chargedPrice)
          : (customPrices[index] ?? item.chargedPrice),
      );
      this.assertExpectedTotal(
        request.expectedTotal,
        prices.reduce((sum, price) => sum.plus(price), new Prisma.Decimal(0)),
        items,
        prices,
        quote.promoCode,
      );
    }
    const repriced = items
      .map((item, index) => ({ item, index, line: quote.lines[index] }))
      .filter(({ item, index }) => isRepriced(item, index));
    const promoCode = request.keepPromoCode
      ? request.promoCode
      : await this.appliedPromoCode(old, request, pricing, {
          servicesCode: quote.promoCode,
          visitStartAt,
          // Σ listPrice the booking will have: new prices of re-priced items, the rest kept.
          servicesListTotal: items.reduce(
            (sum, item, index) =>
              sum.plus(
                isRepriced(item, index)
                  ? quote.lines[index].listPrice
                  : item.listPrice,
              ),
            new Prisma.Decimal(0),
          ),
        });
    return {
      itemIds: repriced.map(({ item }) => item.id),
      itemUpdates: repriced.map(({ item, index, line }) => ({
        where: { id: item.id },
        data: {
          basePrice: line.basePrice,
          staffPrice: line.staffPrice,
          listPrice: line.listPrice,
          discountTotal: line.discountTotal,
          chargedPrice: line.chargedPrice,
          // A line by an abonement has no custom price.
          customPrice: line.abonement ? null : customPrices[index],
          priceAdjustments: { deleteMany: {}, create: line.adjustments },
          ...this.choiceWrite(choices[index], line),
          ...(abonementChoice !== undefined && storedAbonement(line)),
        },
      })),
      promoCode,
      ruleIds: repriced.flatMap(({ line }) =>
        line.adjustments
          .filter(
            (adjustment) =>
              (adjustment.kind as string) === PriceAdjustmentKind.PROMOTION &&
              adjustment.ruleId !== null,
          )
          .map((adjustment) => adjustment.ruleId as string),
      ),
      clientId: request.clientId,
      visitStartAt,
      pricing,
      abonementHold:
        abonementChoice === undefined
          ? null
          : {
              brandId: location.brandId,
              items: items.map((item, index) =>
                isRepriced(item, index)
                  ? storedAbonement(quote.lines[index])
                  : item,
              ),
            },
    };
  }

  /**
   * The promo code stored with the booking: kept when it applies to a service or to a draft
   * product of the visit order priced in the new visit context (a code only on products stays
   * while the visit has such a product, docs/pricing-stage7-api.md).
   */
  private async appliedPromoCode(
    old: BookingWithItems,
    request: BookingRepricingRequest,
    pricing: PricingSession,
    services: {
      servicesCode: PromoCodeResult | null;
      visitStartAt: Date;
      servicesListTotal: Prisma.Decimal;
    },
  ): Promise<string | null> {
    if (services.servicesCode?.status === PromoCodeStatus.APPLIED)
      return services.servicesCode.code;
    if (!request.promoCode) return null;
    // Products of the visit order go by the booking channel, from the same price book.
    const products = await this.orders.quoteVisitDrafts(
      pricing.forSubject({
        kind: QuoteSubjectKind.VISIT,
        channel: promotionChannelOf(old.channel),
        visitStartAt: services.visitStartAt,
        clientId: request.clientId,
        promoCode: request.promoCode,
        bookingId: old.id,
      }),
      old.id,
      services.servicesListTotal,
    );
    const merged = mergePromoCodeResults(
      services.servicesCode,
      products?.promoCode ?? null,
    );
    return merged?.status === PromoCodeStatus.APPLIED ? merged.code : null;
  }

  /** A new pick is stored; a stored one is reset to AUTO when its discount did not apply. */
  private choiceWrite(
    choice: LineDiscountChoice | undefined,
    line: ServiceLinePrice,
  ): Partial<BookingItemDiscountChoice> {
    if (!choice) return {};
    if (!choice.fallbackToAuto) return storedDiscountChoice(choice);
    return discountChoiceHeld(choice, line)
      ? {}
      : storedDiscountChoice(undefined);
  }

  /** Items in booking order: the order of the price lines. */
  private ordered(items: BookingWithItems['items']): BookingWithItems['items'] {
    return [...items].sort(byItemOrder);
  }

  /**
   * As an online booking: a total above the one the caller saw is 409 PRICE_CHANGED; a lower
   * one is taken (docs/loyalty-stage3-api.md, section 9).
   */
  private assertExpectedTotal(
    expected: string,
    total: Prisma.Decimal,
    items: BookingWithItems['items'],
    prices: Prisma.Decimal[],
    promoCode: PromoCodeResult | null,
  ): void {
    if (total.lte(expected)) return;
    throw new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT, {
      expectedTotal: expected,
      total: MoneyUtils.format(total),
      items: items.map((item, index) => ({
        serviceId: item.serviceId,
        serviceTitle: item.serviceTitle,
        staffId: item.staffId,
        staffName: item.staffName,
        price: MoneyUtils.format(prices[index]),
      })),
      promoCode,
    });
  }
}
