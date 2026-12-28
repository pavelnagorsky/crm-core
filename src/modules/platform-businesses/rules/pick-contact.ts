import { PlatformBusinessProfile } from '@prisma/client';
import { DirectoryLocation } from '../../location/directory/interfaces/directory-location.interface.js';
import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';
import { PlatformContactKind } from '../enums/platform-contact-kind.enum.js';
import { PlatformContact } from '../interfaces/platform-contact.interface.js';

/** Whom to call: the contact written down, the owner, a location; without any phone, the email of the owner. */
export function pickContact(
  profile: Pick<PlatformBusinessProfile, 'contactName' | 'contactPhone'> | null,
  owner: Pick<UserContact, 'name' | 'phone' | 'email'> | null,
  locations: readonly Pick<DirectoryLocation, 'name' | 'phone'>[],
): PlatformContact | null {
  if (profile?.contactPhone)
    return {
      kind: PlatformContactKind.PROFILE,
      name: profile.contactName,
      value: profile.contactPhone,
    };
  if (owner?.phone)
    return {
      kind: PlatformContactKind.OWNER,
      name: owner.name,
      value: owner.phone,
    };
  const location = locations.find(({ phone }) => phone);
  if (location)
    return {
      kind: PlatformContactKind.LOCATION,
      name: location.name,
      value: location.phone!,
    };
  return owner?.email
    ? {
        kind: PlatformContactKind.OWNER_EMAIL,
        name: owner.name,
        value: owner.email,
      }
    : null;
}
