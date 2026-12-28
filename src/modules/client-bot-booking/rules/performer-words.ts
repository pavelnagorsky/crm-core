import { StaffKind } from '@prisma/client';
import { TermGender } from '../../location/terms/enums/term-gender.enum.js';
import { TermForms } from '../../location/terms/interfaces/term-forms.interface.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';

const THIS: Record<TermGender, string> = {
  [TermGender.M]: 'Этот',
  [TermGender.F]: 'Эта',
  [TermGender.N]: 'Это',
};
const OF_THIS: Record<TermGender, string> = {
  [TermGender.M]: 'этого',
  [TermGender.F]: 'этой',
  [TermGender.N]: 'этого',
};
const OTHER: Record<TermGender, string> = {
  [TermGender.M]: 'Другой',
  [TermGender.F]: 'Другая',
  [TermGender.N]: 'Другое',
};
const CLOSED: Record<TermGender, string> = {
  [TermGender.M]: 'недоступен',
  [TermGender.F]: 'недоступна',
  [TermGender.N]: 'недоступно',
};

/** The word of the location for whoever does the visit. */
export function performerTerm(
  { terms }: Pick<BotPlace, 'terms'>,
  kind: StaffKind,
): TermForms {
  return kind === StaffKind.RESOURCE ? terms.resource : terms.person;
}

/** Whether the booking page of the location names them. */
export function isKindShown(
  { showStaff, showResources }: Pick<BotPlace, 'showStaff' | 'showResources'>,
  kind: StaffKind,
): boolean {
  return kind === StaffKind.RESOURCE ? showResources : showStaff;
}

/** Lines of a visit without the names the booking page hides. */
export function withShownNames<
  T extends { staffName: string; staffKind: StaffKind },
>(place: BotPlace, items: readonly T[]): T[] {
  return items.map((item) =>
    isKindShown(place, item.staffKind) ? item : { ...item, staffName: '' },
  );
}

/** «Этот мастер сейчас не принимает», «Эта комната сейчас недоступна». */
export function goneText(place: BotPlace, kind: StaffKind): string {
  const { nom, gender } = performerTerm(place, kind);
  return `${THIS[gender]} ${nom} сейчас ${kind === StaffKind.RESOURCE ? CLOSED[gender] : 'не принимает'}`;
}

/** «Другой мастер», «Другая комната». */
export function otherText(place: BotPlace, kind: StaffKind): string {
  const { nom, gender } = performerTerm(place, kind);
  return `${OTHER[gender]} ${nom}`;
}

/** «У этого мастера свободного времени нет.» */
export function busyText(place: BotPlace, kind: StaffKind): string {
  const { gen, gender } = performerTerm(place, kind);
  return `У ${OF_THIS[gender]} ${gen} свободного времени нет.`;
}
