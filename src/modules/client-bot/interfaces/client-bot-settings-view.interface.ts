import { ClientBotSettings, File } from '@prisma/client';

export type ClientBotSettingsView = Pick<
  ClientBotSettings,
  'greeting' | 'about' | 'aiEnabled' | 'guestCapOff'
> & {
  /** The own logo; null: the logo of the brand. */
  logoFile: File | null;
  locations: {
    id: string;
    name: string;
    address: string | null;
    enabled: boolean;
  }[];
};
