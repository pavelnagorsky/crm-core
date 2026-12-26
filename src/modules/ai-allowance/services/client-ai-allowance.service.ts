import { Injectable } from '@nestjs/common';
import { AiFeature, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { AiAddonTermCalculator } from '../../billing/compute/ai-addon-term.calculator.js';
import { AI_TRIAL_PERIOD } from '../../billing/constants/ai-features.js';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import { ClientAiRefusal } from '../enums/client-ai-refusal.enum.js';
import { ClientAiSource } from '../interfaces/client-ai-source.interface.js';
import { ClientAiUsage } from '../interfaces/client-ai-usage.interface.js';
import { ClientDialogGivenBack } from '../interfaces/client-dialog-given-back.interface.js';
import { ClientDialogPerson } from '../interfaces/client-dialog-person.interface.js';
import { ClientDialogTaken } from '../interfaces/client-dialog-taken.type.js';
import { clientAiSource } from '../rules/client-ai-source.js';
import { clientAiStatus } from '../rules/client-ai-status.js';
import { guestCaps } from '../rules/guest-caps.js';
import { AiAllowanceService } from './ai-allowance.service.js';
import { AiNoticesService } from './ai-notices.service.js';
import { AiSettings } from './ai-settings.service.js';
import { AiSpendingService } from './ai-spending.service.js';
import { ClientGuestUseService } from './client-guest-use.service.js';

type Tx = Prisma.TransactionClient;

type Opening =
  | { terms: AiAddonTerms; source: ClientAiSource }
  | { refusal: ClientAiRefusal };

const FEATURE = AiFeature.CLIENT_BOOKING;

const refused = (refusal: ClientAiRefusal): ClientDialogTaken => ({
  period: null,
  refusal,
});

/**
 * The allowance of the AI for clients, counted in dialogues of the trial or of a paid month. The order of locks: the chat
 * (of the caller), Subscription, AiAllowanceUse, ClientBotGuestUse.
 */
@Injectable()
export class ClientAiAllowanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly billing: BillingFacade,
    private readonly settings: AiSettings,
    private readonly allowance: AiAllowanceService,
    private readonly guests: ClientGuestUseService,
    private readonly spending: AiSpendingService,
    private readonly notices: AiNoticesService,
  ) {}

  /**
   * Counts a new dialogue inside the transaction that opens it, before the first call of the model. A refusal writes
   * nothing, the transaction may go on.
   */
  async takeDialog(
    brandId: string,
    person: ClientDialogPerson,
    tx: Tx,
    now = new Date(),
  ): Promise<ClientDialogTaken> {
    let terms = await this.billing.addonTerms(brandId, FEATURE, tx, now);
    // A payment confirmed right now has to see what is left of the trial, and the last dialogue its paid months.
    if (terms && AiAddonTermCalculator.isTrialRunning(terms, now))
      terms = await this.billing.lockAddonTerms(brandId, FEATURE, tx, now);
    const opening = await this.open(terms, tx, now);
    if ('refusal' in opening) return refused(opening.refusal);
    const { source } = opening;
    const { period, limit, isTrial } = source;
    const scope = { brandId, feature: FEATURE };

    const used = await this.allowance.takeOne(scope, period, limit, tx);
    if (used === null) return refused(ClientAiRefusal.OVER);
    if (person.isGuest) {
      const day = dayOf(opening.terms, now);
      if (!(await this.takeGuest(brandId, source, day, person, tx))) {
        await this.allowance.release(scope, period, tx);
        return refused(ClientAiRefusal.GUEST_LIMIT);
      }
    }

    const goesOn = isTrial && opening.terms.months.length > 0;
    if (isTrial && used >= limit)
      await this.billing.endAddonTrial(opening.terms, FEATURE, tx, now);
    // Paid months follow the trial at once: there is nothing to warn about.
    if (!goesOn)
      await this.notices.requestsUsed(
        scope,
        {
          used,
          limit,
          period,
          renewsOn: isTrial ? null : dayOf(opening.terms, source.endsAt),
        },
        tx,
      );
    return { period, refusal: null };
  }

  /**
   * The dialogue gave nothing. The caller makes sure it is given back once. A trial ended by it stays ended.
   */
  async returnDialog(
    brandId: string,
    { period, isGuest, startedAt }: ClientDialogGivenBack,
    tx: Tx,
  ): Promise<void> {
    await this.allowance.release({ brandId, feature: FEATURE }, period, tx);
    if (!isGuest) return;
    const terms = await this.billing.addonTerms(brandId, FEATURE, tx);
    if (terms) await this.guests.release(brandId, dayOf(terms, startedAt), tx);
    await this.guests.release(brandId, period, tx);
  }

  /** Whether a new dialogue would be taken now; null: it would. Writes nothing. */
  async clientAccess(
    brandId: string,
    person: ClientDialogPerson,
    now = new Date(),
  ): Promise<ClientAiRefusal | null> {
    const terms = await this.billing.addonTerms(
      brandId,
      FEATURE,
      undefined,
      now,
    );
    const opening = await this.open(terms, this.db, now);
    if ('refusal' in opening) return opening.refusal;
    const { used, limit, guests } = await this.counted(
      brandId,
      opening.terms,
      opening.source,
      now,
    );
    if (used >= limit) return ClientAiRefusal.OVER;
    const isCapped = person.isGuest && !person.guestCapOff;
    return isCapped && (isUsed(guests.day) || isUsed(guests.period))
      ? ClientAiRefusal.GUEST_LIMIT
      : null;
  }

  /**
   * Whether a dialogue already taken goes on; null: it does. Neither the term nor the limits stop it: only a closed
   * business, the switches of Klendo and the double ceiling do.
   */
  async dialogStop(
    brandId: string,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<ClientAiRefusal | null> {
    const terms = await this.billing.addonTerms(brandId, FEATURE, tx, now);
    const refusal = this.closed(terms);
    if (refusal) return refusal;
    return (await this.isPaused(terms!, true, tx, now))
      ? ClientAiRefusal.PAUSED
      : null;
  }

  /** The same for a dialogue of the salon with its own bot: nobody pays for it. */
  async testStop(
    brandId: string,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<ClientAiRefusal | null> {
    const terms = await this.billing.addonTerms(brandId, FEATURE, tx, now);
    const refusal = this.closed(terms);
    if (refusal) return refusal;
    return (await this.isPaused(terms!, false, tx, now))
      ? ClientAiRefusal.PAUSED
      : null;
  }

  /** What is used, for the cabinet and the admin panel. */
  async usageOf(
    brandId: string,
    terms: AiAddonTerms | null,
    now: Date,
  ): Promise<ClientAiUsage> {
    const source = terms && (await this.source(terms, this.db, now));
    return {
      status: clientAiStatus(terms, source, now),
      current:
        terms && source && (await this.counted(brandId, terms, source, now)),
    };
  }

  /** What the dialogues are counted in, whether the business may use it now or not. */
  async source(
    terms: AiAddonTerms,
    tx: Tx,
    now: Date,
  ): Promise<ClientAiSource | null> {
    const trialUsed = AiAddonTermCalculator.isTrialRunning(terms, now)
      ? await this.allowance.used(
          { brandId: terms.subscription.brandId, feature: FEATURE },
          AI_TRIAL_PERIOD,
          tx,
        )
      : 0;
    return clientAiSource(terms, trialUsed, now);
  }

  /** Everything but the counters: whether there is something to count in. */
  private async open(
    terms: AiAddonTerms | null,
    tx: Tx,
    now: Date,
  ): Promise<Opening> {
    const refusal = this.closed(terms);
    if (refusal) return { refusal };
    const source = await this.source(terms!, tx, now);
    if (!source) return { refusal: ClientAiRefusal.OFF };
    return (await this.isPaused(terms!, !source.isTrial, tx, now))
      ? { refusal: ClientAiRefusal.PAUSED }
      : { terms: terms!, source };
  }

  private closed(terms: AiAddonTerms | null): ClientAiRefusal | null {
    if (!terms || terms.isClosed) return ClientAiRefusal.BRAND_CLOSED;
    return terms.addon?.disabledAt || !this.settings.enabled
      ? ClientAiRefusal.OFF
      : null;
  }

  private isPaused(
    { settings }: AiAddonTerms,
    hasPaid: boolean,
    tx: Tx,
    now: Date,
  ): Promise<boolean> {
    return this.spending.isOver(FEATURE, { hasPaid, settings }, tx, now);
  }

  private async takeGuest(
    brandId: string,
    source: ClientAiSource,
    day: string,
    { guestCapOff }: ClientDialogPerson,
    tx: Tx,
  ): Promise<boolean> {
    const caps = guestCaps(source);
    const cap = (limit: number) => (guestCapOff ? null : limit);
    if (!(await this.guests.takeOne(brandId, day, cap(caps.day), tx)))
      return false;
    if (await this.guests.takeOne(brandId, source.period, cap(caps.period), tx))
      return true;
    await this.guests.release(brandId, day, tx);
    return false;
  }

  private async counted(
    brandId: string,
    terms: AiAddonTerms,
    source: ClientAiSource,
    now: Date,
  ): Promise<NonNullable<ClientAiUsage['current']>> {
    const { period } = source;
    const [used, guests] = await Promise.all([
      this.allowance.used({ brandId, feature: FEATURE }, period),
      this.guests.used(brandId, { day: dayOf(terms, now), period }),
    ]);
    const caps = guestCaps(source);
    return {
      ...source,
      used,
      guests: {
        day: { used: guests.day, limit: caps.day },
        period: { used: guests.period, limit: caps.period },
      },
    };
  }
}

/** YYYY-MM-DD in the time zone of the business. */
function dayOf({ subscription }: AiAddonTerms, date: Date): string {
  return TimeUtils.zonedDateStr(date, subscription.timezone);
}

function isUsed({ used, limit }: { used: number; limit: number }): boolean {
  return used >= limit;
}
