import { HttpStatus, Injectable } from '@nestjs/common';
import { PriceRuleKind, PromotionChannel, PromotionClientFilter } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { promotionStaffGroups } from '../rules/promotion-staff-groups.rules.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { PriceRuleStatus } from '../enums/price-rule-status.enum.js';
import { MailingPromotionOption } from '../interfaces/mailing-promotion-option.interface.js';
import { PriceRuleRecord } from '../interfaces/price-rule-record.interface.js';
import { BookingSetupPromotions } from '../interfaces/booking-setup-promotions.interface.js';
import { PublicPromotionLinkView } from '../interfaces/public-promotion-link-view.interface.js';
import { PublicPromotionView } from '../interfaces/public-promotion-view.interface.js';
import { toPricingRuleEntry } from '../rules/price-rule-entry.rules.js';
import { isProductTarget } from '../rules/price-rule-input.rules.js';
import { nextRuleDate, priceRuleSchedule } from '../rules/price-rule-schedule.rules.js';
import {
  buildPromotionConditions,
  buildPromotionTerms,
  promotionConditionsInput,
  promotionScopeText,
  promotionSizeText,
} from '../rules/promotion-conditions.rules.js';
import { PriceRuleCatalogService } from './price-rule-catalog.service.js';
import { PricingContextService } from './pricing-context.service.js';
import { PriceRuleReadService } from './price-rule-read.service.js';

const dateOf = (date: Date | null): string | null =>
  date ? TimeUtils.dateOnlyStr(date) : null;

/**
 * Promotions as clients see them (docs/pricing-stage4-api.md): the list of the booking page
 * and the shared promotion link. Conditions leave out "Осталось X из N": the remaining count
 * lives in bookings, which pricing does not read.
 */
@Injectable()
export class PromotionPublicService {
  constructor(
    private readonly reads: PriceRuleReadService,
    private readonly catalog: PriceRuleCatalogService,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly context: PricingContextService,
  ) {}

  /**
   * Enabled live promotions shown as promotions, online, without a promo code, that reach a
   * service or bundle and are in force today or start by `windowEnd` (the online booking
   * window): their visit dates and booking period are not over and a visit day falls in
   * [today, windowEnd]. A promotion only on products is not public (docs/pricing-stage7-api.md).
   * `hasPromoCodes`: the same for promotions with a code, shown as promotions or not. A used
   * up code still counts, so a guest who holds it can enter it and read why it does not work.
   */
  async listForBookingSetup(
    locationId: string,
    today: string,
    windowEnd: string,
  ): Promise<BookingSetupPromotions> {
    const rules = (await this.reads.listLivePromotions(locationId)).filter(
      (rule) =>
        (rule.channels ?? []).includes(PromotionChannel.ONLINE) &&
        reachesServices(rule) &&
        isCurrent(rule, today, windowEnd),
    );
    return {
      promotions: await this.toViews(
        locationId,
        rules.filter(
          (rule) => rule.showAsPromotion && rule.promoCode === null,
        ),
      ),
      hasPromoCodes: rules.some((rule) => rule.promoCode !== null),
    };
  }

  /**
   * One promotion for the shared link, a promo code promotion too (the code is not
   * returned). 404 PROMOTION_NOT_FOUND when it is archived, disabled, of another location,
   * over, or only on products.
   */
  async findPublic(
    locationId: string,
    promotionId: string,
    today: string,
    code?: string,
  ): Promise<PublicPromotionLinkView> {
    const rule = (await this.reads.listLivePromotions(locationId)).find(
      (item) => item.id === promotionId,
    );
    if (!rule || !reachesServices(rule) || !isCurrent(rule, today, null))
      throw new AppException(
        ErrorCode.PROMOTION_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const [[view], usedUp] = await Promise.all([
      this.toViews(locationId, [rule]),
      this.context.isUsedUp(rule),
    ]);
    return {
      ...view,
      codeMatches:
        rule.promoCode === null || !code?.trim()
          ? null
          : code.trim().toUpperCase() === rule.promoCode,
      usedUp,
      online: (rule.channels ?? []).includes(PromotionChannel.ONLINE),
    };
  }

  /**
   * Promotions a mailing link of the location can carry (docs/mailings-api.md, section 3.4):
   * enabled, not archived, online, reaching a service or bundle, running today or starting
   * later. Promo code promotions too: the link carries the code.
   */
  async listForMailings(locationId: string, today: string): Promise<MailingPromotionOption[]> {
    const result: MailingPromotionOption[] = [];
    for (const rule of await this.reads.listLivePromotions(locationId)) {
      if (!(rule.channels ?? []).includes(PromotionChannel.ONLINE) || !reachesServices(rule))
        continue;
      const { status } = priceRuleSchedule(rule, today);
      if (status !== PriceRuleStatus.ACTIVE && status !== PriceRuleStatus.SCHEDULED) continue;
      result.push({
        id: rule.id,
        locationId,
        name: rule.name,
        publicName: rule.publicName,
        promoCode: rule.promoCode,
        birthday: rule.clientFilter === PromotionClientFilter.BIRTHDAY,
        status,
      });
    }
    return result;
  }

  /** Names of promotions of the location by id, archived and ended ones included. */
  async promotionNames(locationId: string, ids: readonly string[]): Promise<Map<string, string>> {
    const rules = await this.reads.listRecordsByIds(locationId, ids);
    return new Map(rules.map((rule) => [rule.id, rule.name]));
  }

  /** The location "today", for callers that have only the location. */
  async locationToday(locationId: string, now = new Date()): Promise<string> {
    const { timezone } = await this.locations.getBookingSettings(locationId);
    return TimeUtils.zonedDateStr(now, timezone);
  }

  private async toViews(
    locationId: string,
    rules: readonly PriceRuleRecord[],
  ): Promise<PublicPromotionView[]> {
    if (rules.length === 0) return [];
    const [{ currency }, targets, performers, terms] = await Promise.all([
      this.locations.getBookingSettings(locationId),
      this.catalog.nameTargets(
        locationId,
        rules.flatMap((rule) =>
          rule.targets.map((target) => ({
            type: target.targetType,
            id: target.targetId,
            excluded: target.excluded,
          })),
        ),
      ),
      this.staff.listInLocation(locationId, StaffScope.PERFORMERS),
      this.locations.getTerms(locationId),
    ]);
    const nameOf = new Map(
      targets.map((target) => [`${target.type}:${target.id}`, target.name]),
    );
    return rules.map((rule) => {
      const input = promotionConditionsInput(rule, {
        targets: rule.targets.map((target) => ({
          type: target.targetType,
          name: nameOf.get(`${target.targetType}:${target.targetId}`) ?? null,
          excluded: target.excluded,
        })),
        staffGroups: promotionStaffGroups(
          rule.staff.map(({ staffId }) => staffId),
          performers,
          terms,
        ),
        currency,
        usageCount: null,
      });
      return {
      id: rule.id,
      publicName: rule.publicName ?? rule.name,
      publicDescription: rule.publicDescription,
      valueType: rule.valueType,
      value: rule.value,
      clientFilter: rule.clientFilter,
      requiresCode: rule.promoCode !== null,
      sizeText: promotionSizeText(input),
      scopeText: promotionScopeText(input),
      minVisitTotal: rule.minVisitTotal,
      terms: buildPromotionTerms(input),
      conditions: buildPromotionConditions(input),
      appliesToAllServices: rule.appliesToAllServices,
      targets: rule.targets.map((target) => ({
        type: target.targetType,
        id: target.targetId,
        excluded: target.excluded,
      })),
      };
    });
  }
}

/** The promotion reaches a service or bundle: all of them or an included service-kind target. */
function reachesServices(rule: PriceRuleRecord): boolean {
  return (
    rule.appliesToAllServices ||
    rule.targets.some(
      (target) => !target.excluded && !isProductTarget(target.targetType),
    )
  );
}

/**
 * Not over: the booking period has not ended and a visit day is still ahead; with
 * `windowEnd`, that day must come by then and booking must have started by then.
 */
function isCurrent(
  rule: PriceRuleRecord,
  today: string,
  windowEnd: string | null,
): boolean {
  if (rule.kind !== PriceRuleKind.PROMOTION) return false;
  const bookingTo = dateOf(rule.bookingTo);
  const bookingFrom = dateOf(rule.bookingFrom);
  if (bookingTo !== null && bookingTo < today) return false;
  if (windowEnd !== null && bookingFrom !== null && bookingFrom > windowEnd)
    return false;
  const next = nextRuleDate(toPricingRuleEntry(rule), today);
  if (next === null) return false;
  return windowEnd === null || next <= windowEnd;
}
