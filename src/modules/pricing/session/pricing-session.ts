import { Prisma } from '@prisma/client';
import { ReadConsistency } from '../../../shared/cache/enums/read-consistency.enum.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientDiscountSource } from '../engine/enums/client-discount-source.enum.js';
import { PriceRuleKind } from '../engine/enums/price-rule-kind.enum.js';
import { PromotionChannel } from '../engine/enums/promotion-channel.enum.js';
import { LineDiscountChoice } from '../engine/interfaces/line-discount-choice.interface.js';
import { PricingSnapshot } from '../engine/interfaces/pricing-snapshot.interface.js';
import { QuoteClient } from '../engine/interfaces/quote-client.interface.js';
import { QuoteContext } from '../engine/interfaces/quote-context.interface.js';
import { VisitTime } from '../engine/interfaces/visit-time.interface.js';
import { PriceBook } from '../engine/price-book.js';
import { PricingMode } from '../enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../enums/quote-subject-kind.enum.js';
import { LoadedPriceBook } from '../interfaces/loaded-price-book.interface.js';
import { ProductPriceQuote } from '../interfaces/product-price-quote.interface.js';
import { PromotionLimitRow } from '../interfaces/promotion-limit-row.interface.js';
import { QuoteSubject } from '../interfaces/quote-subject.interface.js';
import { ServicePriceQuote } from '../interfaces/service-price-quote.interface.js';
import { ServicePriceRequest } from '../interfaces/service-price-request.interface.js';
import { SessionProductsRequest } from '../interfaces/session-products-request.interface.js';
import { SubjectFacts } from '../interfaces/subject-facts.interface.js';
import type { PricingFacade } from '../pricing.facade.js';
import { PricingContextService } from '../services/pricing-context.service.js';
import { PricingSnapshotService } from '../services/pricing-snapshot.service.js';

const UNKNOWN_CLIENT: QuoteClient = {
  known: false,
  isNew: false,
  birthday: null,
  servicesDiscountBp: null,
  productsDiscountBp: null,
  servicesDiscountSource: null,
  productsDiscountSource: null,
  levelName: null,
};

/** Shared by the sessions of one request that price from the same snapshot (forSubject). */
type BookHolder = { loaded?: Promise<LoadedPriceBook> };

/**
 * Prices of one request (docs/refactoring-plan.md, D5): one snapshot, one compiled price book
 * and the facts of one subject, each read once and only when asked for. PREVIEW reads the
 * cached snapshot and promotion uses at most 30 seconds old; STORE reads a fresh snapshot and,
 * with a transaction, locks the limited promotions and counts them in it. Open one with
 * PricingFacade.open.
 */
export class PricingSession {
  private facts?: Promise<SubjectFacts | null>;
  private servicesContext?: Promise<QuoteContext | null>;

  constructor(
    private readonly facade: PricingFacade,
    private readonly snapshots: PricingSnapshotService,
    private readonly subjects: PricingContextService,
    readonly locationId: string,
    readonly mode: PricingMode,
    readonly subject: QuoteSubject | null,
    private readonly tx?: Prisma.TransactionClient,
    private readonly holder: BookHolder = {},
  ) {}

  /**
   * Another subject priced from the same snapshot and book (booking creation prices its
   * products for the client it resolved). Reads of the new session run in `tx`.
   */
  forSubject(
    subject: QuoteSubject,
    tx?: Prisma.TransactionClient,
  ): PricingSession {
    return new PricingSession(
      this.facade,
      this.snapshots,
      this.subjects,
      this.locationId,
      this.mode,
      subject,
      tx,
      this.holder,
    );
  }

  /** Prices of the location indexed for many lookups, compiled once per session. */
  async book(): Promise<PriceBook> {
    return (await this.load()).book;
  }

  async snapshot(): Promise<PricingSnapshot> {
    return (await this.load()).snapshot;
  }

  /**
   * Promotions and client discounts of the service lines; null without a subject (no
   * discounts). Read once per session.
   */
  context(): Promise<QuoteContext | null> {
    this.servicesContext ??= this.buildServicesContext();
    return this.servicesContext;
  }

  /**
   * Promotions and client discounts of product lines with their picks. Product lines of a
   * visit count the booking period from the day the booking was made.
   */
  async productContext(
    choice: Record<number, LineDiscountChoice>,
  ): Promise<QuoteContext | null> {
    const facts = await this.subjectFacts();
    if (!facts || !this.subject) return null;
    const visit =
      this.subject.kind === QuoteSubjectKind.VISIT ? this.subject : null;
    return {
      channel: visit ? visit.channel : PromotionChannel.ADMIN,
      nowMs: facts.now.getTime(),
      today: TimeUtils.zonedDateStr(
        facts.edited?.createdAt ?? facts.now,
        facts.timezone,
      ),
      visitStartMs: visit?.visitStartAt?.getTime() ?? null,
      client: this.quoteClient(facts),
      promoCode: this.subject.promoCode?.trim() || null,
      usage: facts.usage,
      choice,
      abonements: [],
    };
  }

  /** The known client of the subject (found by id or phone); null when there is none. */
  async clientId(): Promise<string | null> {
    return (await this.subjectFacts())?.client?.id ?? null;
  }

  /** Service lines of the subject visit (PricingFacade.quoteWithBook with the session context). */
  async quoteServices(
    request: Omit<ServicePriceRequest, 'context'>,
  ): Promise<ServicePriceQuote> {
    const book = await this.book();
    return this.facade.quoteWithBook(book, {
      ...request,
      context: await this.context(),
    });
  }

  /**
   * Product lines of the subject (docs/pricing-stage7-api.md): at the visit start (now while
   * the time is not chosen) or at the sale moment.
   */
  async quoteProducts(
    request: SessionProductsRequest,
  ): Promise<ProductPriceQuote> {
    const { book, snapshot } = await this.load();
    const time = this.productTime(snapshot.timezone);
    return this.facade.quoteProductsWithBook(book, {
      lines: request.lines,
      time,
      context: await this.productContext(request.choice),
      otherListTotal: request.otherListTotal,
    });
  }

  /**
   * In the transaction that writes the prices: the limited promotions `ruleIds` still have room
   * for the subject client at the visit start (the sale moment); its booking and order are not
   * counted. Otherwise 409 PROMOTION_NOT_APPLICABLE.
   */
  async holdLimits(
    tx: Prisma.TransactionClient,
    ruleIds: readonly (string | null)[],
  ): Promise<void> {
    const subject = this.subject;
    if (!subject) return;
    if (subject.kind === QuoteSubjectKind.SALE)
      return this.subjects.assertLimitsHeld(
        tx,
        this.locationId,
        ruleIds,
        subject.clientId,
        subject.at,
        null,
        subject.orderId,
      );
    await this.subjects.assertLimitsHeld(
      tx,
      this.locationId,
      ruleIds,
      subject.clientId ?? null,
      subject.visitStartAt ?? new Date(),
      subject.bookingId ?? null,
    );
  }

  private load(): Promise<LoadedPriceBook> {
    this.holder.loaded ??= this.snapshots
      .load(
        this.locationId,
        this.mode === PricingMode.STORE
          ? ReadConsistency.FRESH
          : ReadConsistency.CACHED,
      )
      .then((snapshot) => ({
        snapshot,
        book: new PriceBook(
          snapshot,
          TimeUtils.zonedDateStr(new Date(), snapshot.timezone),
        ),
      }));
    return this.holder.loaded;
  }

  private subjectFacts(): Promise<SubjectFacts | null> {
    const subject = this.subject;
    if (!subject) return Promise.resolve(null);
    this.facts ??= this.subjects.facts(this.locationId, subject, {
      tx: this.tx,
      lock: this.mode === PricingMode.STORE && this.tx !== undefined,
      snapshotLimits: async () => limitedPromotions(await this.snapshot()),
      cachedUsage: this.mode === PricingMode.PREVIEW && this.tx === undefined,
    });
    return this.facts;
  }

  private async buildServicesContext(): Promise<QuoteContext | null> {
    const facts = await this.subjectFacts();
    const subject = this.subject;
    if (!facts || !subject) return null;
    if (subject.kind === QuoteSubjectKind.SALE) return this.productContext({});
    return {
      channel: subject.channel,
      nowMs: facts.now.getTime(),
      // The booking period looks at the day of booking, the lead time at now.
      today: TimeUtils.zonedDateStr(
        subject.bookedAt ?? facts.now,
        facts.timezone,
      ),
      visitStartMs: subject.visitStartAt?.getTime() ?? null,
      client: this.quoteClient(facts),
      promoCode: subject.promoCode?.trim() || null,
      usage: facts.usage,
      ...(subject.choice && { choice: subject.choice }),
      ...(subject.abonementChoice && {
        abonementChoice: subject.abonementChoice,
      }),
      abonements: facts.abonements,
    };
  }

  /**
   * The client as discounts see it: the client discount of each kind is the larger of the
   * personal one and the one of the loyalty level (docs/loyalty-stage2-api.md, section 5), the
   * personal one on a tie. One CLIENT_DISCOUNT layer either way, titled by its source.
   */
  private quoteClient(facts: SubjectFacts): QuoteClient {
    const { client } = facts;
    if (client === undefined) return UNKNOWN_CLIENT;
    if (client === null) return { ...UNKNOWN_CLIENT, known: true, isNew: true };
    const level = facts.levelDiscount;
    const services = bestClientDiscount(
      percentBp(client.servicesDiscountPercent),
      level?.servicesBp ?? null,
    );
    const products = bestClientDiscount(
      percentBp(client.productsDiscountPercent),
      level?.productsBp ?? null,
    );
    const byLevel =
      services.source === ClientDiscountSource.LEVEL ||
      products.source === ClientDiscountSource.LEVEL;
    return {
      known: true,
      isNew: facts.isNew,
      birthday: client.birthDate
        ? TimeUtils.dateOnlyStr(client.birthDate).slice(5)
        : null,
      servicesDiscountBp: services.bp,
      productsDiscountBp: products.bp,
      servicesDiscountSource: services.source,
      productsDiscountSource: products.source,
      levelName: byLevel && level ? level.levelName : null,
    };
  }

  /** Date and minute of product lines: the visit start or the sale moment, local. */
  private productTime(timezone: string): VisitTime {
    const subject = this.subject;
    const at =
      subject?.kind === QuoteSubjectKind.SALE
        ? subject.at
        : (subject?.visitStartAt ?? new Date());
    return {
      date: TimeUtils.zonedDateStr(at, timezone),
      minute: TimeUtils.dateToMinutes(at, timezone),
    };
  }
}

/** A personal percent as basis points; null without one. */
function percentBp(percent: Prisma.Decimal | null): number | null {
  return percent === null ? null : MoneyUtils.toMinor(percent);
}

/** The larger of the personal and the level discount, the personal one on a tie. */
function bestClientDiscount(
  personalBp: number | null,
  levelBp: number | null,
): { bp: number | null; source: ClientDiscountSource | null } {
  if (levelBp !== null && levelBp > 0 && (personalBp === null || levelBp > personalBp))
    return { bp: levelBp, source: ClientDiscountSource.LEVEL };
  return personalBp === null
    ? { bp: null, source: null }
    : { bp: personalBp, source: ClientDiscountSource.PERSONAL };
}

/** Live promotions with a usage limit, as the snapshot has them. */
function limitedPromotions(snapshot: PricingSnapshot): PromotionLimitRow[] {
  return snapshot.rules
    .filter(
      (rule) =>
        rule.kind === PriceRuleKind.PROMOTION &&
        rule.promotion !== null &&
        (rule.promotion.usageLimitTotal !== null ||
          rule.promotion.usageLimitPerClient !== null),
    )
    .map((rule) => ({
      id: rule.id,
      usageLimitTotal: rule.promotion!.usageLimitTotal,
      usageLimitPerClient: rule.promotion!.usageLimitPerClient,
      usageLimitPeriod: rule.promotion!
        .usageLimitPeriod as PromotionLimitRow['usageLimitPeriod'],
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
