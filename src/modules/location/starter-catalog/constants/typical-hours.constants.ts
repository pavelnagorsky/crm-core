import { BusinessType } from '@prisma/client';
import { HoursDay } from '../../hours/interfaces/hours-day.interface.js';

const everyDay = (open: number, close: number): readonly HoursDay[] =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    openMinute: open * 60,
    closeMinute: close * 60,
  }));

/**
 * Hours the launch step offers to a location of a rental type, confirmed with one button
 * (docs/resources-rental-tech.md, 3.4). Types without resources start without a suggestion.
 */
export const TYPICAL_HOURS: Partial<Record<BusinessType, readonly HoursDay[]>> = {
  [BusinessType.PHOTO_STUDIO]: everyDay(9, 21),
  [BusinessType.BILLIARDS]: everyDay(12, 24),
  [BusinessType.KARAOKE]: everyDay(16, 24),
  [BusinessType.SAUNA]: everyDay(10, 24),
  [BusinessType.GAMING_CLUB]: everyDay(10, 24),
  [BusinessType.CAR_WASH]: everyDay(8, 22),
  [BusinessType.SPORTS_COURTS]: everyDay(8, 23),
};
