import { AbonementLineChoice } from './abonement-line-choice.interface.js';

/** One line as AbonementMatcher sees it. */
export interface AbonementLineRequest {
  serviceId: string;
  /** Price level of the staff member; null - the default level (also when nobody is chosen yet). */
  levelId: string | null;
  /** Local date of the visit, YYYY-MM-DD. */
  date: string;
  choice: AbonementLineChoice | undefined;
  /** A line with a custom price goes by an abonement only when one is picked (ACCOUNT). */
  hasCustomPrice: boolean;
  /** False: a guest's line of a company booking, no abonement goes by it (NOT_CLIENT_SHARE). */
  clientShare: boolean;
  /** An hourly (RANGE) line: no abonement covers it (docs/resources-rental-tech.md, 5.4). */
  hourly: boolean;
}
