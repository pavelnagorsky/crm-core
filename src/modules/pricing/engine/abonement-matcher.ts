import { AbonementChoiceMode } from './enums/abonement-choice-mode.enum.js';
import { AbonementUnusableReason } from './enums/abonement-unusable-reason.enum.js';
import { AbonementLineRequest } from './interfaces/abonement-line-request.interface.js';
import { AbonementOption } from './interfaces/abonement-option.interface.js';
import { LineAbonementMatch } from './interfaces/line-abonement-match.interface.js';
import { PricingAbonementCounter } from './interfaces/pricing-abonement-counter.interface.js';
import { PricingAbonementEntry } from './interfaces/pricing-abonement-entry.interface.js';
import { PricingLevelEntry } from './interfaces/pricing-level-entry.interface.js';

interface Covering {
  entry: PricingAbonementEntry;
  counter: PricingAbonementCounter;
}

/**
 * Which abonement pays for each line of one visit (docs/loyalty-stage3-api.md, section 5).
 * Pure: the abonements, their reserve and the levels come from the caller. Lines take visits
 * in booking order: with one free visit for two lines only the first goes by the abonement.
 * One matcher per visit quote: it remembers the visits earlier lines took.
 */
export class AbonementMatcher {
  private readonly taken = new Map<string, number>();
  private readonly defaultLevelId: string | null;

  constructor(
    private readonly entries: readonly PricingAbonementEntry[],
    private readonly levels: ReadonlyMap<string, PricingLevelEntry>,
  ) {
    this.defaultLevelId =
      [...levels.values()].find((level) => level.isDefault)?.id ?? null;
  }

  /** No abonement for the line and none offered (no abonements, a fixed-price bundle). */
  static none(
    choice: AbonementLineRequest['choice'],
    covered = false,
  ): LineAbonementMatch {
    const mode = choice?.mode ?? AbonementChoiceMode.AUTO;
    return {
      abonement: null,
      options: [],
      choice: mode,
      rejected:
        mode === AbonementChoiceMode.ACCOUNT &&
        choice?.accountId &&
        !covered &&
        !choice.fallbackToAuto
          ? {
              accountId: choice.accountId,
              reason: AbonementUnusableReason.NOT_COVERED,
            }
          : null,
    };
  }

  /** Decides the line and, when an abonement pays for it, takes one visit of its counter. */
  match(line: AbonementLineRequest): LineAbonementMatch {
    if (line.hourly) return AbonementMatcher.none(line.choice);
    const covering = this.covering(line.serviceId);
    const options = covering.map((item) => this.option(item, line));
    const usable = (index: number) => options[index].usable;
    let mode = line.choice?.mode ?? AbonementChoiceMode.AUTO;
    let pickedIndex = -1;
    if (mode === AbonementChoiceMode.ACCOUNT) {
      const index = covering.findIndex(
        (item) => item.entry.accountId === line.choice?.accountId,
      );
      if (index >= 0 && usable(index)) pickedIndex = index;
      else if (!line.choice?.fallbackToAuto)
        return {
          abonement: null,
          options,
          choice: mode,
          rejected: {
            accountId: line.choice?.accountId ?? '',
            reason:
              index >= 0
                ? (options[index].reason as AbonementUnusableReason)
                : AbonementUnusableReason.NOT_COVERED,
          },
        };
      else mode = AbonementChoiceMode.AUTO;
    }
    if (mode === AbonementChoiceMode.AUTO && !line.hasCustomPrice)
      pickedIndex = options.findIndex((option) => option.usable);
    if (pickedIndex < 0)
      return { abonement: null, options, choice: mode, rejected: null };

    const { entry, counter } = covering[pickedIndex];
    const free = options[pickedIndex].remaining;
    this.taken.set(counter.counterId, (this.taken.get(counter.counterId) ?? 0) + 1);
    return {
      abonement: {
        accountId: entry.accountId,
        counterId: counter.counterId,
        name: entry.name,
        visitPrice: counter.visitPrice,
        remaining: free - 1,
        total: counter.total,
        validUntil: entry.validUntil,
      },
      options,
      choice: mode,
      rejected: null,
    };
  }

  /**
   * Abonements with a counter that has the service, in AUTO order: the one that ends first
   * (a term not started - by its last day), then the one sold first.
   */
  private covering(serviceId: string): Covering[] {
    const covering: Covering[] = [];
    for (const entry of this.entries) {
      const counter = entry.counters.find((item) =>
        item.serviceIds.includes(serviceId),
      );
      if (counter) covering.push({ entry, counter });
    }
    return covering.sort(
      (a, b) =>
        a.entry.lastDay.localeCompare(b.entry.lastDay) ||
        a.entry.issuedAtMs - b.entry.issuedAtMs ||
        a.entry.accountId.localeCompare(b.entry.accountId),
    );
  }

  /** Checks in the order of the contract: client share, level, last day, freeze, free visits. */
  private option(
    { entry, counter }: Covering,
    line: AbonementLineRequest,
  ): AbonementOption {
    const remaining = Math.max(
      0,
      counter.balance -
        counter.reserved -
        (this.taken.get(counter.counterId) ?? 0),
    );
    // A staff member without a level, or with one no longer in the location, is on the default.
    const levelId =
      line.levelId !== null && this.levels.has(line.levelId)
        ? line.levelId
        : this.defaultLevelId;
    const freeze = entry.freezes.find(
      (item) => item.startDate <= line.date && line.date <= item.endDate,
    );
    // No template level of this location (it has no levels, or got them after the sale): all staff.
    const locationLevels = entry.levelIds.filter((id) => this.levels.has(id));
    const levelFits =
      locationLevels.length === 0 ||
      (levelId !== null && locationLevels.includes(levelId));
    // A guest's line of a company booking: the abonement belongs to the contact alone.
    const reason = !line.clientShare
      ? AbonementUnusableReason.NOT_CLIENT_SHARE
      : !levelFits
        ? AbonementUnusableReason.LEVEL
        : line.date > entry.lastDay
          ? AbonementUnusableReason.ENDS_BEFORE
          : freeze
            ? AbonementUnusableReason.FROZEN
            : remaining <= 0
              ? AbonementUnusableReason.NO_FREE_VISITS
              : null;
    return {
      accountId: entry.accountId,
      name: entry.name,
      remaining,
      total: counter.total,
      validUntil: entry.validUntil,
      usable: reason === null,
      reason,
      levelNames:
        reason === AbonementUnusableReason.LEVEL
          ? locationLevels
              .map((id) => this.levels.get(id)?.name)
              .filter((name): name is string => name !== undefined)
          : [],
      frozenUntil:
        reason === AbonementUnusableReason.FROZEN && freeze
          ? freeze.endDate
          : null,
    };
  }
}
