import { Location } from '@prisma/client';
import { InviteStaff } from './invite-staff.interface.js';

/** Where and when clients are invited. */
export interface InvitePlace {
  location: Location;
  today: string;
  day: string;
  staff: InviteStaff[];
}
