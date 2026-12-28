import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';

export interface BrandWithoutSubscription {
  brandId: string;
  brandName: string;
  createdAt: Date;
  /** The earliest first. */
  owners: UserContact[];
}
