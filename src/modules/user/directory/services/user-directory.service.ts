import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { normalizeSearchText } from '../../../../shared/utils/search-text.js';
import { userContactCondition } from '../queries/user-contact-condition.js';
import { UserContact } from '../interfaces/user-contact.interface.js';

/** Accounts for the platform admin. */
@Injectable()
export class UserDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  async contacts(ids: string[]): Promise<UserContact[]> {
    if (!ids.length) return [];
    const users = await this.db.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        lastSeenAt: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });
    return users.map(({ firstName, lastName, ...user }) => ({
      ...user,
      name: [firstName, lastName].filter(Boolean).join(' ') || null,
    }));
  }

  /** Ids of accounts whose name, email or phone holds the text, the newest first. */
  async findIdsByContact(text: string, take = 500): Promise<string[]> {
    const term = normalizeSearchText(text);
    if (!term) return [];
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT u."id" FROM "User" u
      WHERE ${userContactCondition(term)}
      ORDER BY u."createdAt" DESC, u."id"
      LIMIT ${take}`;
    return rows.map((row) => row.id);
  }
}
