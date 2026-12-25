import { Injectable } from '@nestjs/common';
import { ClientVisitReadService } from '../../bookings/aggregates/services/client-visit-read.service.js';
import { ClientMailingReadService } from '../../clients/services/client-mailing-read.service.js';
import { LoyaltyAudienceFacade } from '../../loyalty/loyalty-audience.facade.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  MAILING_ABONEMENT_ENDING_DAYS,
  MAILING_ABONEMENT_ENDING_VISITS,
  MAILING_BONUSES_EXPIRING_DAYS,
} from '../constants/mailing.constants.js';
import { MailingFutureBookingFilter } from '../enums/mailing-future-booking-filter.enum.js';
import { MailingAudienceEntry } from '../interfaces/mailing-audience-entry.interface.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';
import { MailingCampaignFilters } from '../interfaces/mailing-campaign-filters.interface.js';

/**
 * Who a one-off mailing goes to now (docs/mailings-api.md, section 3.6): clients of the brand
 * with a completed visit that pass every filter, in client id order, each with the location of
 * the last visit. The owners answer their filters: clients, visits, loyalty.
 */
@Injectable()
export class MailingAudienceService {
  constructor(
    private readonly clients: ClientMailingReadService,
    private readonly visits: ClientVisitReadService,
    private readonly loyalty: LoyaltyAudienceFacade,
    private readonly bonusPrograms: BonusProgramFacade,
  ) {}

  async audience(
    context: MailingBrandContext,
    filters: MailingCampaignFilters,
    now: Date,
  ): Promise<MailingAudienceEntry[]> {
    const brandId = context.brandId;
    const locationIds = context.locations.map((location) => location.id);
    const today = TimeUtils.zonedDateStr(now, context.timezone);
    const [base, served, withServices, future, levelOf] = await Promise.all([
      this.clients.audience(brandId, filters),
      filters.staffIds.length ? this.visits.clientsServedBy(locationIds, filters.staffIds) : null,
      filters.serviceIds.length
        ? this.visits.clientsWithServices(locationIds, filters.serviceIds)
        : null,
      filters.futureBooking === MailingFutureBookingFilter.ANY
        ? null
        : this.visits.clientsWithFutureBooking(locationIds, now),
      filters.levelIds.length ? this.levels(brandId, filters.levelIds) : null,
    ]);
    const [burning, ending] = await Promise.all([
      filters.bonusesExpiring ? this.burning(context, today) : null,
      filters.abonementEnding
        ? this.loyalty.clientsWithEndingAbonements(
            brandId,
            today,
            TimeUtils.addDaysStr(today, MAILING_ABONEMENT_ENDING_DAYS),
            MAILING_ABONEMENT_ENDING_VISITS,
          )
        : null,
    ]);
    const active = new Set(locationIds);
    return base
      .filter(({ clientId, lastVisitLocationId }) => {
        if (!active.has(lastVisitLocationId)) return false;
        if (served && !served.has(clientId)) return false;
        if (withServices && !withServices.has(clientId)) return false;
        if (future && future.has(clientId) !== (filters.futureBooking === MailingFutureBookingFilter.YES))
          return false;
        if (levelOf && !levelOf(clientId)) return false;
        if (burning && !burning.has(clientId)) return false;
        if (ending && !ending.has(clientId)) return false;
        return true;
      })
      .map(({ clientId, lastVisitLocationId, lastVisitAt }) => ({
        clientId,
        locationId: lastVisitLocationId,
        lastVisitAt,
      }));
  }

  /** Whether a client is on one of the levels; a client without a bonus account is on the first one. */
  private async levels(
    brandId: string,
    levelIds: readonly string[],
  ): Promise<(clientId: string) => boolean> {
    const [program, accounts] = await Promise.all([
      this.bonusPrograms.find(brandId),
      this.loyalty.bonusLevels(brandId),
    ]);
    const firstLevelId = program?.levels[0]?.id ?? null;
    const wanted = new Set(levelIds);
    return (clientId) => {
      const level = accounts.get(clientId) ?? firstLevelId;
      return level !== null && wanted.has(level);
    };
  }

  private async burning(context: MailingBrandContext, today: string): Promise<Set<string>> {
    const program = await this.bonusPrograms.find(context.brandId);
    if (!program) return new Set();
    return this.loyalty.clientsWithBurningBonuses(
      context.brandId,
      program,
      context.timezone,
      today,
      TimeUtils.addDaysStr(today, MAILING_BONUSES_EXPIRING_DAYS),
    );
  }
}
