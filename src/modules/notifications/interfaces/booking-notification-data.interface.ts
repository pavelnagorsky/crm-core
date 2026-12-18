import { PerformerRow } from './performer-row.interface.js';

export interface BookingNotificationData {
  id: string;
  locationId: string;
  clientEmail: string;
  clientFirstName: string;
  clientLastName: string;
  serviceTitle: string;
  /** One row per kind of performer, in the location's words: «Мастер: Анна», «Стол: Пул 3». */
  performers: PerformerRow[];
  /** Names of people only: a review is about them, never about a table or a room. */
  personNames: string;
  startAt: Date;
  endAt: Date;
  timezone: string;
}
