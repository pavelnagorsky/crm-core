import { weekdayDayText } from '../../../shared/time/date-text.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { INVITE_TEXT_LENGTH } from '../constants/team-bot-invites.constants.js';
import { InvitePlace } from '../interfaces/invite-place.interface.js';
import { InviteStaff } from '../interfaces/invite-staff.interface.js';

/** What the person sends to the client from their own Telegram. `salon` - as the client knows it. */
export function inviteText(
  firstName: string,
  salon: string,
  { location, day }: InvitePlace,
  { name, free }: InviteStaff,
  now: Date,
): string {
  const hello = firstName.trim()
    ? `${firstName.trim()}, здравствуйте!`
    : 'Здравствуйте!';
  const { nom } = locationTerms(location).person;
  const date = weekdayDayText(day, location.timezone, now);
  const textWith = (windows: InviteStaff['free']) =>
    `${hello} Это ${salon}. Есть свободное время: ${date}, ${windows
      .map(({ from, to }) => `${from}-${to}`)
      .join(', ')}, ${nom} ${name}. Записать вас?`;
  const shown = [...free];
  while (shown.length > 1 && textWith(shown).length > INVITE_TEXT_LENGTH)
    shown.pop();
  return textWith(shown).slice(0, INVITE_TEXT_LENGTH);
}
