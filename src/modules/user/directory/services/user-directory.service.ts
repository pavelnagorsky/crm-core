import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { normalizeSearchText } from '../../../../shared/utils/search-text.js';
import { userContactCondition } from '../queries/user-contact-condition.js';
import { UserContactMatch } from '../interfaces/user-contact-match.interface.js';
import { UserContactQuery } from '../interfaces/user-contact-query.interface.js';
import { UserContact } from '../interfaces/user-contact.interface.js';

const CONTACT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  lastSeenAt: true,
  emailVerifiedAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

/** Accounts for the platform admin. */
@Injectable()
export class UserDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  async contacts(ids: string[]): Promise<UserContact[]> {
    if (!ids.length) return [];
    const users = await this.db.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: CONTACT_SELECT,
    });
    return users.map(withName);
  }

  /** Accounts with exactly this email or phone, the newest last. */
  async findByContact({
    email,
    phone,
  }: UserContactQuery): Promise<UserContactMatch[]> {
    const same: Prisma.UserWhereInput[] = [
      // Stored in lower case. A case-insensitive match would be ILIKE, where a typed `%` means everyone.
      ...(email ? [{ email: email.trim().toLowerCase() }] : []),
      ...(phone ? [{ phone }] : []),
    ];
    if (!same.length) return [];
    const users = await this.db.user.findMany({
      where: { OR: same },
      select: { ...CONTACT_SELECT, phoneVerifiedAt: true },
      orderBy: { createdAt: 'asc' },
    });
    return users.map(withName);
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

function withName<
  T extends { firstName: string | null; lastName: string | null },
>({ firstName, lastName, ...user }: T) {
  return {
    ...user,
    name: [firstName, lastName].filter(Boolean).join(' ') || null,
  };
}
