import { MailingPromotionChoice } from '../interfaces/mailing-promotion-choice.interface.js';

/**
 * The promotion choices of a scenario or a mailing can be saved: at most one per location, a
 * location of the brand, a promotion of that location that is live now.
 */
export function promotionChoicesValid(
  choices: readonly MailingPromotionChoice[],
  liveByLocation: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const seen = new Set<string>();
  for (const choice of choices) {
    if (seen.has(choice.locationId)) return false;
    seen.add(choice.locationId);
    if (!liveByLocation.get(choice.locationId)?.has(choice.priceRuleId)) return false;
  }
  return true;
}

/** The promotion a link from the location carries: the choice, if it is still live. */
export function promotionForLocation(
  choices: readonly MailingPromotionChoice[],
  locationId: string,
  liveByLocation: ReadonlyMap<string, ReadonlySet<string>>,
): string | null {
  const choice = choices.find((item) => item.locationId === locationId);
  return choice && liveByLocation.get(locationId)?.has(choice.priceRuleId)
    ? choice.priceRuleId
    : null;
}

/** Choices whose promotion is no longer live: the «Акция закончилась» warnings. */
export function endedPromotionChoices(
  choices: readonly MailingPromotionChoice[],
  liveByLocation: ReadonlyMap<string, ReadonlySet<string>>,
): MailingPromotionChoice[] {
  return choices.filter((choice) => !liveByLocation.get(choice.locationId)?.has(choice.priceRuleId));
}

/**
 * «День рождения» before its first setup: the first live birthday promotion of each location,
 * so the salon sees it in the dialog before saving (docs/mailings-plan.md, section 4.3).
 */
export function birthdayPreselection(
  options: readonly { id: string; locationId: string; birthday: boolean }[],
): MailingPromotionChoice[] {
  const picked = new Map<string, string>();
  for (const option of options)
    if (option.birthday && !picked.has(option.locationId)) picked.set(option.locationId, option.id);
  return [...picked].map(([locationId, priceRuleId]) => ({ locationId, priceRuleId }));
}

/** Ids of the live promotions by location. */
export function livePromotionSets(
  options: readonly { id: string; locationId: string }[],
): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const option of options) {
    const set = result.get(option.locationId) ?? new Set<string>();
    set.add(option.id);
    result.set(option.locationId, set);
  }
  return result;
}
