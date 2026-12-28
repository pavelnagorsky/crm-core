import { AccessRole } from '../../access/directory/interfaces/access-role.interface.js';
import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';

export interface PlatformBusinessMember {
  user: UserContact;
  roles: (AccessRole & { locationName: string | null })[];
}
