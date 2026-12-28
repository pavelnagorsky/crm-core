import { Injectable } from '@nestjs/common';
import { PlatformRequest } from '@prisma/client';
import { AccessDirectoryService } from '../../access/directory/services/access-directory.service.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { UserContactQuery } from '../../user/directory/interfaces/user-contact-query.interface.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import { ContactMatch } from '../enums/contact-match.enum.js';
import { PossibleUser } from '../interfaces/possible-user.interface.js';
import { RequestAuthor } from '../interfaces/request-author.interface.js';

/** Finds whose request it is. Only a contact its owner confirmed links a request by itself. */
@Injectable()
export class RequestPersonService {
  constructor(
    private readonly users: UserDirectoryService,
    private readonly access: AccessDirectoryService,
    private readonly brands: BrandDirectoryService,
  ) {}

  async byUser(userId: string): Promise<RequestAuthor> {
    return { userId, brandId: await this.onlyBusinessOf(userId) };
  }

  /**
   * The email comes first: a phone number is often shared or passed on. A known phone next to another email links
   * nobody: the answer goes to that email, and anyone may type a phone of a salon.
   */
  async byConfirmedContact(contacts: UserContactQuery): Promise<RequestAuthor> {
    const found = await this.users.findByContact(contacts);
    const owner =
      found.find(
        (user) => user.emailVerifiedAt && sameEmail(user.email, contacts.email),
      ) ??
      found.find(
        (user) =>
          user.phoneVerifiedAt &&
          samePhone(user.phone, contacts.phone) &&
          (!contacts.email || sameEmail(user.email, contacts.email)),
      );
    return owner ? this.byUser(owner.id) : { userId: null, brandId: null };
  }

  /** «Возможно, это …» of a request without a person, without the ones already rejected. */
  async guess(
    request: Pick<
      PlatformRequest,
      'userId' | 'email' | 'phone' | 'dismissedUserIds'
    >,
  ): Promise<PossibleUser | null> {
    if (request.userId) return null;
    const found = (await this.users.findByContact(request)).filter(
      ({ id }) => !request.dismissedUserIds.includes(id),
    );
    const byEmail = found.find(({ email }) => sameEmail(email, request.email));
    if (byEmail) return { user: byEmail, matchedBy: ContactMatch.EMAIL };
    const byPhone = found.find(({ phone }) => samePhone(phone, request.phone));
    return byPhone ? { user: byPhone, matchedBy: ContactMatch.PHONE } : null;
  }

  /** The business of a person when there is exactly one to choose from. */
  async onlyBusinessOf(userId: string): Promise<string | null> {
    const roles = await this.access.rolesOf([userId]);
    const businesses = (
      await this.brands.findMany(roles.map(({ brandId }) => brandId))
    ).filter(({ deletedAt }) => !deletedAt);
    return businesses.length === 1 ? businesses[0].id : null;
  }
}

function sameEmail(a: string | null, b: string | null): boolean {
  return a !== null && a === b?.trim().toLowerCase();
}

function samePhone(a: string | null, b: string | null): boolean {
  return a !== null && a === b;
}
