import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';
import { ContactMatch } from '../enums/contact-match.enum.js';

/** «Возможно, это …»: nobody confirmed that the contact belongs to this person. */
export interface PossibleUser {
  user: UserContact;
  matchedBy: ContactMatch;
}
