import { StaffKind } from '@prisma/client';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { durationText } from '../../../shared/time/duration-text.js';
import { TermForms } from '../../location/terms/interfaces/term-forms.interface.js';
import { pluralizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { TextLine } from '../interfaces/text-line.interface.js';

/** «1 человек», «2 человека», «5 человек». */
export function peopleText(count: number): string {
  return `${count} ${russianPlural(count, 'человек', 'человека', 'человек')}`;
}

/**
 * Text lines of a booking with the items behind each (docs/resources-rental-tech.md, 6): equal lines of one stage glue into
 * one, the order of the first appearance is kept. A company counts people («Маникюр · 2 человека»),
 * resources count places with the word of the location («Пул · 2 ч · 2 стола»), a resource line
 * with guests counts them («Сауна · 2 ч · 6 человек»); an hourly line shows its length. A single
 * fixed line stays the title.
 */
export function groupTextLines<T extends TextLine>(
  items: readonly T[],
  resourceTerm: TermForms,
): { text: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = [
      item.stage,
      item.serviceTitle,
      item.hourly ? item.serviceDuration : '',
    ].join('\u0000');
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()].map((group) => {
    const [line] = group;
    return {
      text: [
        line.serviceTitle,
        ...(line.hourly ? [durationText(line.serviceDuration)] : []),
        ...countText(line, group.length, resourceTerm),
      ].join(' · '),
      items: group,
    };
  });
}

/** Only the texts of the lines. */
export function groupLinesForText(
  items: readonly TextLine[],
  resourceTerm: TermForms,
): string[] {
  return groupTextLines(items, resourceTerm).map(({ text }) => text);
}

function countText(
  line: TextLine,
  count: number,
  resourceTerm: TermForms,
): string[] {
  if (count > 1)
    return [
      line.staffKind === StaffKind.RESOURCE
        ? `${count} ${pluralizeTerm(count, resourceTerm)}`
        : peopleText(count),
    ];
  return line.people > 1 ? [peopleText(line.people)] : [];
}
