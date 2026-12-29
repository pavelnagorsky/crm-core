import { ClientInviteMark } from '@prisma/client';
import { ShownPhone } from '../../clients/finder/interfaces/shown-phone.interface.js';
import { InvitePlace } from './invite-place.interface.js';
import { InviteReason } from './invite-reason.interface.js';
import { InviteStaff } from './invite-staff.interface.js';

export interface InviteDetails {
  place: InvitePlace;
  id: string;
  name: string;
  phone: ShownPhone;
  lastVisit: string | null;
  /** Null: their master has no free time that day any more. */
  staff: InviteStaff | null;
  reason: InviteReason | null;
  isBooked: boolean;
  /** Banned or opted out of mailings. */
  refusesInvites: boolean;
  text: string | null;
  mark: ClientInviteMark | null;
}
