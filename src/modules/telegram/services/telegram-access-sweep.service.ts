import { Injectable, Logger } from '@nestjs/common';
import { TelegramLink } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { isLinkLive } from '../rules/is-link-live.js';
import { screenHash } from '../utils/screen-hash.js';
import { TelegramCardsService } from './telegram-cards.service.js';

/**
 * Numbers and notes of clients leave the chat with the access. Access is lost in many ways (removed from the team,
 * other rights, a staff card taken away, a deleted location, a password reset), so instead of following each of them
 * the access of people with clients in the chat is compared with the one the cards were drawn by.
 */
@Injectable()
export class TelegramAccessSweep {
  private readonly logger = new Logger(TelegramAccessSweep.name);

  constructor(
    private readonly cards: TelegramCardsService,
    private readonly access: AccessService,
    private readonly staff: StaffService,
  ) {}

  /** How many people have another access than before. One failure does not stop the others. */
  async run(): Promise<number> {
    let changed = 0;
    // One by one: nobody waits for it, and it must not take the connections of requests.
    for (const link of await this.cards.linksWithClients())
      try {
        const hash = await this.hashOf(link);
        if (hash === link.accessHash) continue;
        await this.cards.refreshClients(link.id, hash);
        changed += 1;
      } catch (error) {
        this.logger.error(
          `telegram access is not checked: linkId=${link.id} error=${String(error)}`,
        );
      }
    return changed;
  }

  private async hashOf({ userId, connectedAt }: TelegramLink): Promise<string> {
    const [access, profiles] = await Promise.all([
      this.access.freshUserAccess(userId),
      this.staff.accessProfilesForUser(userId),
    ]);
    return screenHash([
      // A password reset leaves the rights and ends the link.
      isLinkLive(connectedAt, access),
      canonical(access),
      canonical(profiles.map((row) => row.id)),
    ]);
  }
}

/** The same access in one form, whatever order the database gives the rows in. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map((item) => JSON.stringify(canonical(item))).sort();
  if (value === null || typeof value !== 'object') return value;
  return Object.entries(value)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, item]) => [key, canonical(item)]);
}
