import { TelegramAwaitedText } from '@prisma/client';
import { AiAllowance } from '../../ai-allowance/interfaces/ai-allowance.interface.js';
import { BrandClosedReason } from '../../billing/enums/brand-closed-reason.enum.js';
import { TelegramSessionLocation } from './telegram-session-location.interface.js';

/** What the bot knows about a person for one update, docs/telegram-bot-api.md «Session». */
export interface TelegramSession {
  accessToken: string;
  person: { firstName: string; name: string };
  /** An administrator of Klendo: may open any business. */
  admin: boolean;
  brands: {
    id: string;
    name: string;
    owner: boolean;
    closed: BrandClosedReason | null;
    billingUrl: string;
  }[];
  lostBrand: string | null;
  currentBrandId: string | null;
  locations: TelegramSessionLocation[];
  /** One of `locations`. */
  currentLocationId: string | null;
  recentBrands: { id: string; name: string }[];
  awaitedText: TelegramAwaitedText | null;
  askedText: string | null;
  menuVersion: number;
  assistant: AiAllowance;
  links: {
    cabinet: string;
    notifications: string;
    support: string;
  };
}
