import { StaffKind } from '@prisma/client';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { durationText } from '../../../shared/time/duration-text.js';
import { TermForms } from '../../location/terms/interfaces/term-forms.interface.js';
import { pluralizeTerm } from '../../location/terms/rules/location-terms.rules.js';

/** A booking line as the text of a notice sees it. */
type TextLine = {
  serviceTitle: string;
  stage: number;
  staffKind: StaffKind;
  /** Guests on a resource line, 1 elsewhere. */
  people: number;
  serviceDuration: number;
  /** An hourly line: its length is part of the text. */
  hourly: boolean;
};

/** «1 человек», «2 человека», «5 человек». */
export function peopleText(count: number): string {
  return `${count} ${russianPlural(count, 'человек', 'человека', 'человек')}`;
}

/**
 * Text lines of a booking (docs/resources-rental-tech.md, 6): equal lines of one stage glue into
 * one, the order of the first appearance is kept. A company counts people («Маникюр · 2 человека»),
 * resources count places with the word of the location («Пул · 2 ч · 2 стола»), a resource line
 * with guests counts them («Сауна · 2 ч · 6 человек»); an hourly line shows its length. A single
 * fixed line stays the title.
 */
export function groupLinesForText(
  items: readonly TextLine[],
  resourceTerm: TermForms,
): string[] {
  const groups = new Map<string, { line: TextLine; count: number }>();
  for (const item of items) {
    const key = [
      item.stage,
      item.serviceTitle,
      item.hourly ? item.serviceDuration : '',
    ].join('\u0000');
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { line: item, count: 1 });
  }
  return [...groups.values()].map(({ line, count }) =>
    [
      line.serviceTitle,
      ...(line.hourly ? [durationText(line.serviceDuration)] : []),
      ...countText(line, count, resourceTerm),
    ].join(' · '),
  );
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
