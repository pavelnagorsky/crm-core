import {
  BusinessType,
  PlatformBusinessProfile,
  PlatformBusinessStage,
  PlatformBusinessState,
} from '@prisma/client';
import { BrandSubscriptionState } from '../../billing/interfaces/brand-subscription-state.interface.js';
import { BrandDirectoryEntry } from '../../brand/directory/interfaces/brand-directory-entry.interface.js';
import { DirectoryLocation } from '../../location/directory/interfaces/directory-location.interface.js';
import { StaffCounts } from '../../staff/directory/interfaces/staff-counts.interface.js';
import { UserContact } from '../../user/directory/interfaces/user-contact.interface.js';
import { PlatformPrimaryAction } from '../enums/platform-primary-action.enum.js';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';
import { PlatformContact } from './platform-contact.interface.js';

/** All the administrator sees about a business in a list; the other platform modules read it too. */
export interface PlatformBusinessRow extends BrandDirectoryEntry {
  /** Null: not computed yet, the business is new. */
  activity: PlatformBusinessState | null;
  stage: PlatformBusinessStage;
  profile: PlatformBusinessProfile | null;
  businessType: BusinessType | null;
  city: string | null;
  locations: DirectoryLocation[];
  staff: StaffCounts;
  /** The earliest one. */
  owner: UserContact | null;
  contact: PlatformContact | null;
  subscription: BrandSubscriptionState | null;
  subscriptionMark: PlatformSubscriptionMark;
  primaryAction: PlatformPrimaryAction | null;
}
