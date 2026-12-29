import { BotGuest } from '../../client-bot-booking/interfaces/bot-guest.interface.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { DialogBooking } from './dialog-booking.interface.js';
import { SalonFacts } from './salon-facts.interface.js';

/** What one answer works with. The model gives none of it: it names refs, the server knows who and where. */
export interface DialogContext {
  step: DraftStep;
  guest: BotGuest;
  /** Changes when the person turns to another location. */
  facts: SalonFacts;
  bookings: DialogBooking[];
  /** The bot has just asked for the phone and has not got it. */
  isPhoneAsked: boolean;
  /** A question about a price or a length: free times are no answer to it. */
  asksInWords: boolean;
  /** Health, money back, a complaint, being late: a person hears of it whatever the bot answers. */
  isForPerson: boolean;
  /** One visit is one person: a time for one would leave the other without a place. */
  isForSeveral: boolean;
  /** Everything the salon has written has been shown once more before a question goes to a person. */
  hasLookedUp: boolean;
}
