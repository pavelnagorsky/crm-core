import { russianPlural } from '../../../shared/i18n/russian-plural.js';

/** A booking line as the text of a notice sees it. */
type TextLine = { serviceTitle: string; stage: number };

/** «1 человек», «2 человека», «5 человек». */
function peopleText(count: number): string {
  return `${count} ${russianPlural(count, 'человек', 'человека', 'человек')}`;
}

/**
 * Text lines of a booking: equal service titles of one stage glue into one line
 * («Маникюр · 2 человека»), the order of the first appearance is kept. A single line stays the title.
 */
export function groupLinesForText(items: readonly TextLine[]): string[] {
  const groups = new Map<string, { title: string; count: number }>();
  for (const item of items) {
    const key = `${item.stage}\u0000${item.serviceTitle}`;
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { title: item.serviceTitle, count: 1 });
  }
  return [...groups.values()].map(({ title, count }) =>
    count === 1 ? title : `${title} · ${peopleText(count)}`,
  );
}
