import { UserContact } from './user-contact.interface.js';

/** An account found by its exact email or phone, with what the person proved to own. */
export interface UserContactMatch extends UserContact {
  phoneVerifiedAt: Date | null;
}
