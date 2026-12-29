import { TelegramCardText } from './telegram-card-text.interface.js';
import { ShownPhone } from '../../clients/finder/interfaces/shown-phone.interface.js';

/** A booking opened in the bot, as it is now and as this person may see it. */
export interface TelegramBookingScreen {
  /** Of the card. */
  id: string;
  brand: string;
  /** Of the booking: a press answers the version the person saw. */
  version: string;
  text: TelegramCardText;
  phone: ShownPhone | null;
  /** The note of the team about the visit. */
  note: string | null;
  /** The note of the team about the client. */
  clientNote: string | null;
  /** Why a button people look for is not there. */
  hint: string | null;
  actions: ('confirm' | 'move' | 'cancel' | 'noShow' | 'restore')[];
  /** «Записать ещё раз»: there is a client and the person may book here. */
  canRepeat: boolean;
  /** The client card it was opened from. */
  client: string | null;
  /** The page in the cabinet; null: the person does not see the booking any more. */
  url: string | null;
}
