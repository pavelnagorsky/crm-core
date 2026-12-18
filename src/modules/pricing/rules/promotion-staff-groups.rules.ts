import { StaffKind } from '@prisma/client';
import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';
import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { PromotionStaffGroup } from '../interfaces/promotion-staff-group.interface.js';

/** A staff card the promotion can name. */
export interface PromotionStaffMember {
  id: string;
  name: string;
  kind: StaffKind;
}

/**
 * Names of the chosen staff grouped by kind for the conditions text: people first, then resources, each group
 * under the plural word of the location. Ids that are not in `members` (a deleted card) are left out.
 */
export function promotionStaffGroups(
  staffIds: readonly string[],
  members: readonly PromotionStaffMember[],
  terms: LocationTerms,
): PromotionStaffGroup[] {
  const byId = new Map(members.map((member) => [member.id, member]));
  const chosen = staffIds.flatMap((id) => byId.get(id) ?? []);
  const groups: [StaffKind, string][] = [
    [StaffKind.PERSON, capitalizeTerm(terms.person.plural)],
    [StaffKind.RESOURCE, capitalizeTerm(terms.resource.plural)],
  ];
  return groups.flatMap(([kind, title]) => {
    const names = chosen.filter((member) => member.kind === kind).map((member) => member.name);
    return names.length > 0 ? [{ title, names }] : [];
  });
}
