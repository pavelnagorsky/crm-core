import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';

/** A person the administrator should call: without a business, or with a promised follow-up. */
export type AttentionUser = Pick<
  UserContact,
  'id' | 'name' | 'email' | 'phone' | 'createdAt'
>;
