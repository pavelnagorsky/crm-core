import { ShownPhone } from '../../clients/finder/interfaces/shown-phone.interface.js';

/** A client opened in the bot, as this person may see them. */
export interface TelegramClientScreen {
  /** Of the card. */
  id: string;
  /** Of the client; null: nothing of them is left here. */
  client: string | null;
  name: string;
  phone: ShownPhone | null;
  lines: string[];
  /** The note of the team about the client. */
  note: string | null;
  /** The nearest visit when the person may open it. */
  booking: string | null;
  /** The page in the cabinet; null: the person cannot open it. */
  url: string | null;
}
