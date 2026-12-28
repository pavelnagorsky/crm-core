import { ClientBotMissing } from '../enums/client-bot-missing.enum.js';

/** What the bots know of online booking; the module of bookings in a bot tells it. */
export interface ClientBotOpenings {
  /** Empty: the bot may be opened to clients. */
  missing(brandId: string): Promise<ClientBotMissing[]>;
  /** The page to book on without the bot; null: none is published. */
  pageUrl(brandId: string): Promise<string | null>;
}
