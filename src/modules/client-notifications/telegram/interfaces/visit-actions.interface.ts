import { ClientChangeWay } from '../../../bookings/enums/client-change-way.enum.js';

/** What the client may do with a visit from the chat now. */
export interface VisitActions {
  /** Null: nothing to change any more. */
  changeWay: ClientChangeWay | null;
  /** «Опаздываю». */
  canBeLate: boolean;
}
