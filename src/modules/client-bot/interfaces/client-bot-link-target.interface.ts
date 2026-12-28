import { TrafficSource } from '@prisma/client';

/** What a link opens in the bot; nothing set - just the bot. */
export interface ClientBotLinkTarget {
  locationId?: string | null;
  serviceId?: string | null;
  staffId?: string | null;
  source?: TrafficSource | null;
}
