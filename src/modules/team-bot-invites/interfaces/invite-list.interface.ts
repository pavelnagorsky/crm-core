import { InviteClient } from './invite-client.interface.js';
import { InvitePlace } from './invite-place.interface.js';

export interface InviteList extends InvitePlace {
  clients: InviteClient[];
  total: number;
}
