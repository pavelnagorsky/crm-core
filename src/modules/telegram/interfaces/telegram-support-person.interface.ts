import { TelegramSupportBrand } from './telegram-support-brand.interface.js';

/** Who writes to support, known by the connection to the bot of the team. */
export interface TelegramSupportPerson {
  name: string;
  email: string | null;
  brands: TelegramSupportBrand[];
}
