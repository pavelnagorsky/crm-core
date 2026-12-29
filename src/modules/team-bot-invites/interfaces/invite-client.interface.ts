import { InviteReason } from './invite-reason.interface.js';
import { InviteStaff } from './invite-staff.interface.js';

export interface InviteClient {
  id: string;
  name: string;
  staff: InviteStaff;
  reason: InviteReason;
}
