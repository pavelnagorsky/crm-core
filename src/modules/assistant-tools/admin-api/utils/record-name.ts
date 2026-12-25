import { textStart } from '../../../../shared/utils/text-start.js';

const TEXT_MAX = 80;

/** What a person would call the record: a name, a number, a person or the start of its text. */
export function recordName(
  record: Readonly<Record<string, unknown>> | null,
): string | null {
  if (!record) return null;
  const text = (name: string) => {
    const value = record[name];
    return typeof value === 'string' || typeof value === 'number'
      ? String(value).trim()
      : '';
  };
  const person =
    ['firstName', 'clientFirstName', 'authorFirstName']
      .map((first) =>
        [
          text(first),
          text(first.replace('First', 'Last').replace('first', 'last')),
        ]
          .filter(Boolean)
          .join(' '),
      )
      .find(Boolean) || text('clientName');
  const words = text('text') || text('message') || text('subject');
  const parts = [
    text('name') || text('title'),
    text('number') && `№ ${text('number')}`,
    person,
    words &&
      `«${words.length > TEXT_MAX ? `${textStart(words, TEXT_MAX)}...` : words}»`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}
