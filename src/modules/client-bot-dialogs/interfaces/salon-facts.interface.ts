import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { SalonMaster } from './salon-master.interface.js';
import { SalonService } from './salon-service.interface.js';

/** What the AI may tell about a location: the same the booking page shows. */
export interface SalonFacts {
  salon: string;
  place: BotPlace;
  /** Other locations of the bot. */
  others: BotPlace[];
  services: SalonService[];
  /** Shown in online booking; places (tables, courts) are not named. */
  masters: SalonMaster[];
  promotions: { name: string; about: string | null; conditions: string[] }[];
  /** YYYY-MM-DD with the hours: «10:00-21:00», null - closed. */
  days: { day: string; hours: string | null }[];
  /** False: the salon has not told its hours, `days` say nothing about them. */
  hasHours: boolean;
  /** Days a visit may be booked on. */
  today: string;
  lastDay: string;
  /** Moving and cancelling, in words. */
  changeRule: string;
  /** «Что рассказать клиентам». */
  about: string | null;
}
